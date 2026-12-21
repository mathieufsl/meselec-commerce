import { useState } from "react";
import { Download, ExternalLink, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchPennylaneBridge } from "@/finance/lib/erpBridge";
import { getDafStoreForCode } from "@/finance/lib/dafStore";
import type { ClientInvoice, SupplierInvoice } from "@/finance/lib/dafTypes";
import { matchFacturePourPdf } from "@/finance/lib/treso/facturePdf";
import type { TresoFlux } from "@/finance/lib/treso/types";

type DocRef =
  | { kind: "client"; inv: ClientInvoice; pennylaneId: string; societe: string }
  | { kind: "supplier"; inv: SupplierInvoice; pennylaneId: string; societe: string };

function stripSuffix(id: string): string {
  return id.replace(/:(gar|rg)$/, "");
}

/** Retrouve la facture Pennylane liée à un flux tréso (avance factor / retenue comprises). */
function resolveFacturePdf(f: TresoFlux): DocRef | null {
  const raw = stripSuffix(f.editId || f.id);
  const m = raw.match(/^(ci|si):([^:]+):(.+)$/);
  const societe = m?.[2] ?? f.societeCode;
  const pennylaneOrLocal = m?.[3] ?? raw;
  const kindHint =
    m?.[1] === "si" || f.source === "facture_fournisseur"
      ? "supplier"
      : m?.[1] === "ci" ||
          f.source === "facture_client" ||
          f.source === "retenue" ||
          (f.categorie === "affacturage" && f.sens === "entree")
        ? "client"
        : null;
  if (!kindHint || !societe) return null;

  const store = getDafStoreForCode(societe);
  if (kindHint === "client") {
    const inv = matchFacturePourPdf(
      store.clientInvoices,
      societe,
      "ci",
      raw,
      pennylaneOrLocal,
      f.numero,
    );
    if (!inv) return null;
    const pennylaneId = (inv.pennylaneId || inv.id || "").trim();
    if (!pennylaneId && !inv.publicFileUrl) return null;
    return { kind: "client", inv, pennylaneId: pennylaneId || inv.id, societe };
  }

  const inv = matchFacturePourPdf(
    store.supplierInvoices,
    societe,
    "si",
    raw,
    pennylaneOrLocal,
    f.numero,
  );
  if (!inv) return null;
  const pennylaneId = (inv.pennylaneId || inv.id || "").trim();
  if (!pennylaneId && !inv.publicFileUrl) return null;
  return { kind: "supplier", inv, pennylaneId: pennylaneId || inv.id, societe };
}

async function fetchFreshPdfUrl(ref: DocRef): Promise<string | null> {
  const cached = ref.inv.publicFileUrl?.trim() || null;
  try {
    const endpoint = ref.kind === "client" ? "client-invoice" : "supplier-invoice";
    const fresh = await fetchPennylaneBridge<Record<string, unknown>>(
      endpoint,
      { id: ref.pennylaneId },
      { societe: ref.societe },
    );
    const nested =
      fresh && typeof fresh["invoice"] === "object" && fresh["invoice"]
        ? (fresh["invoice"] as Record<string, unknown>)
        : fresh;
    const url =
      (typeof nested["public_file_url"] === "string" && nested["public_file_url"].trim()) || "";
    return url || cached;
  } catch {
    return cached;
  }
}

export function FacturePdfButton({
  flux,
  className,
}: {
  flux: TresoFlux;
  className?: string | undefined;
}) {
  const ref = resolveFacturePdf(flux);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!ref) return null;

  const title =
    ref.kind === "client"
      ? `${ref.inv.client || "Client"}${ref.inv.number ? ` · ${ref.inv.number}` : ""}`
      : `${ref.inv.supplier || "Fournisseur"}${ref.inv.number ? ` · ${ref.inv.number}` : ""}`;

  const openPdf = async () => {
    setOpen(true);
    setError(null);
    setUrl(ref.inv.publicFileUrl?.trim() || null);
    setLoading(true);
    try {
      const fresh = await fetchFreshPdfUrl(ref);
      if (fresh) setUrl(fresh);
      else setError("Aucun PDF sur cette facture. Relance une sync Pennylane.");
    } catch (err) {
      if (!ref.inv.publicFileUrl) {
        setError(err instanceof Error ? err.message : "Impossible de charger le PDF.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={className}
        onClick={() => void openPdf()}
      >
        <FileText className="mr-1.5 h-3.5 w-3.5" />
        Voir le PDF
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[min(90dvh,860px)] w-[min(96vw,920px)] max-w-none flex-col gap-3 p-4 sm:rounded-xl">
          <DialogHeader className="space-y-1 pr-8 text-left">
            <DialogTitle className="truncate text-base">{title}</DialogTitle>
            <DialogDescription>
              Document Pennylane
              {ref.inv.filename ? ` · ${ref.inv.filename}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            {url ? (
              <>
                <Button asChild size="sm" variant="outline">
                  <a href={url} target="_blank" rel="noreferrer">
                    Ouvrir dans un onglet <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                  </a>
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <a href={url} download target="_blank" rel="noreferrer">
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    Télécharger
                  </a>
                </Button>
              </>
            ) : null}
            {loading ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Chargement…
              </span>
            ) : null}
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border/70 bg-muted/30">
            {url ? (
              <iframe title={`PDF ${title}`} src={url} className="h-full w-full bg-white" />
            ) : (
              <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
                {error || (loading ? "Récupération du PDF…" : "PDF indisponible.")}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
