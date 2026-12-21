import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Download, ExternalLink, FileText, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/finance/components/daf/EmptyState";
import { PennylaneBadge } from "@/finance/components/daf/DataSourceStyles";
import { KpiStrip } from "@/finance/components/daf/AppShell";
import {
  InvoiceListItem,
  MetaField,
  MoneyText,
  StatusPill,
} from "@/finance/components/daf/ReadableData";
import { useCompanySelection } from "@/finance/lib/companySelection";
import type { DafStore, SupplierInvoice } from "@/finance/lib/dafTypes";
import { useDafStore } from "@/finance/lib/dafStore";
import { fetchPennylaneBridge } from "@/finance/lib/erpBridge";
import { fmtDateFr, fmtEuro } from "@/finance/lib/format";
import {
  buildFournisseurFiches,
  invoiceDisplayOpen,
  kpisFournisseurs,
  type FournisseurFiche,
} from "@/finance/lib/fournisseurs";
import { supplierStatusLabel, supplierStatusToneClass } from "@/finance/lib/invoiceStatus";
import { isSupplierArchived, supplierOpenAmount } from "@/finance/lib/supplierInvoiceState";
import { buildSupplierSchedule } from "@/finance/lib/supplierSchedule";
import { etatPaiementsFournisseurs } from "@/finance/lib/treso/paiementsPrepares";
import { cn } from "@/lib/utils";

type StatusTab = "all" | "to_pay" | "late" | "prepared";

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function pennylaneId(inv: SupplierInvoice): string | undefined {
  if (inv.pennylaneId) return inv.pennylaneId;
  if (inv.id.includes(":")) return inv.id.split(":").pop();
  return inv.id;
}

function societeCodeOf(inv: SupplierInvoice, fallback?: string): string | undefined {
  if (inv.societeCode) return inv.societeCode;
  if (inv.id.includes(":")) return inv.id.split(":")[0];
  return fallback;
}

function invoiceSortKey(inv: SupplierInvoice): string {
  const open = supplierOpenAmount(inv) > 0.005 ? "0" : "1";
  return `${open}${inv.dueDate || inv.date || "9999"}`;
}

function matchesSupplierTab(
  f: FournisseurFiche,
  tab: StatusTab,
  preparedKeys: Set<string>,
): boolean {
  if (tab === "all") return true;
  if (tab === "to_pay") return f.aPayer > 0.005;
  if (tab === "late") return f.enRetard > 0.005;
  if (tab === "prepared") return preparedKeys.has(f.key);
  return true;
}

function ficheKeyFromInvoice(inv: SupplierInvoice, fiches: FournisseurFiche[]): string | null {
  const hit = fiches.find((f) => f.invoices.some((i) => i.id === inv.id));
  return hit?.key ?? null;
}

export function SupplierInvoicesWorkspace() {
  const store = useDafStore();
  const { primarySociete, isConsolidated } = useCompanySelection();
  const fallbackSociete = isConsolidated ? undefined : primarySociete.code;
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<StatusTab>("to_pay");
  const [selectedSupplierKey, setSelectedSupplierKey] = useState<string | null>(null);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const invoices = store.supplierInvoices;
  const today = todayIso();

  const fiches = useMemo(() => buildFournisseurFiches(invoices, today), [invoices, today]);
  const kpis = useMemo(() => kpisFournisseurs(fiches), [fiches]);
  const schedule = useMemo(() => buildSupplierSchedule(invoices), [invoices]);

  const paiements = useMemo(
    () => etatPaiementsFournisseurs(store as DafStore, today),
    [store, today],
  );

  const preparedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const inv of paiements.prepares) {
      const k = ficheKeyFromInvoice(inv, fiches);
      if (k) keys.add(k);
    }
    return keys;
  }, [paiements.prepares, fiches]);

  const preparedAmount = useMemo(
    () => paiements.prepares.reduce((s, inv) => s + (inv.amountTtc ?? 0), 0),
    [paiements.prepares],
  );

  const counts = useMemo(() => {
    let toPay = 0;
    let late = 0;
    let prepared = 0;
    for (const f of fiches) {
      if (f.aPayer > 0.005) toPay += 1;
      if (f.enRetard > 0.005) late += 1;
      if (preparedKeys.has(f.key)) prepared += 1;
    }
    return { all: fiches.length, to_pay: toPay, late, prepared };
  }, [fiches, preparedKeys]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return fiches.filter((f) => {
      if (!matchesSupplierTab(f, tab, preparedKeys)) return false;
      if (!needle) return true;
      return (
        f.name.toLowerCase().includes(needle) ||
        f.invoices.some(
          (inv) =>
            (inv.number || "").toLowerCase().includes(needle) ||
            (inv.label || "").toLowerCase().includes(needle),
        )
      );
    });
  }, [fiches, q, tab, preparedKeys]);

  const selectedFiche = useMemo(
    () => list.find((f) => f.key === selectedSupplierKey) ?? list[0] ?? null,
    [list, selectedSupplierKey],
  );

  const supplierInvoices = useMemo(() => {
    if (!selectedFiche) return [];
    return [...selectedFiche.invoices].sort((a, b) =>
      invoiceSortKey(a).localeCompare(invoiceSortKey(b)),
    );
  }, [selectedFiche]);

  const selectedInvoice = useMemo(() => {
    if (!supplierInvoices.length) return null;
    return (
      supplierInvoices.find((inv) => inv.id === selectedInvoiceId) ??
      supplierInvoices.find((inv) => supplierOpenAmount(inv) > 0.005) ??
      supplierInvoices[0] ??
      null
    );
  }, [supplierInvoices, selectedInvoiceId]);

  useEffect(() => {
    if (!list.length) {
      setSelectedSupplierKey(null);
      return;
    }
    if (selectedSupplierKey && list.some((f) => f.key === selectedSupplierKey)) return;
    setSelectedSupplierKey(list[0]?.key ?? null);
  }, [list, selectedSupplierKey]);

  useEffect(() => {
    if (!supplierInvoices.length) {
      setSelectedInvoiceId(null);
      return;
    }
    if (selectedInvoiceId && supplierInvoices.some((i) => i.id === selectedInvoiceId)) return;
    const preferOpen = supplierInvoices.find((inv) => supplierOpenAmount(inv) > 0.005);
    setSelectedInvoiceId(preferOpen?.id ?? supplierInvoices[0]?.id ?? null);
  }, [supplierInvoices, selectedInvoiceId]);

  useEffect(() => {
    let cancelled = false;
    async function loadPdf(inv: SupplierInvoice) {
      setPdfError(null);
      setPdfUrl(inv.publicFileUrl ?? null);
      const id = pennylaneId(inv);
      const societe = societeCodeOf(inv, fallbackSociete);
      if (!id || !societe) {
        if (!inv.publicFileUrl) setPdfError("PDF indisponible (re-sync Pennylane).");
        return;
      }
      setPdfLoading(true);
      try {
        const fresh = await fetchPennylaneBridge<Record<string, unknown>>(
          "supplier-invoice",
          { id },
          { societe },
        );
        if (cancelled) return;
        const nested =
          fresh && typeof fresh["invoice"] === "object" && fresh["invoice"]
            ? (fresh["invoice"] as Record<string, unknown>)
            : fresh;
        const url =
          (typeof nested["public_file_url"] === "string" && nested["public_file_url"].trim()) || "";
        if (url) setPdfUrl(url);
        else if (!inv.publicFileUrl) setPdfError("Aucun PDF sur cette facture.");
      } catch (err) {
        if (cancelled) return;
        if (!inv.publicFileUrl) {
          setPdfError(err instanceof Error ? err.message : "Impossible de charger le PDF.");
        }
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    }
    if (selectedInvoice) void loadPdf(selectedInvoice);
    else {
      setPdfUrl(null);
      setPdfError(null);
      setPdfLoading(false);
    }
    return () => {
      cancelled = true;
    };
  }, [selectedInvoice, fallbackSociete]);

  if (invoices.length === 0) {
    return (
      <EmptyState
        title="Aucun fournisseur"
        description="Lancez Sync Pennylane depuis Réglages pour charger les factures."
        actionLabel="Réglages"
        actionTo="/finance/reglages"
      />
    );
  }

  return (
    <div className="flex flex-col gap-3 lg:h-full lg:min-h-0 lg:overflow-hidden">
      <div className="shrink-0 space-y-3">
        <KpiStrip
          items={[
            {
              label: "À payer",
              value: fmtEuro(kpis.aPayer),
              hint: `${kpis.nbFournisseursOuverts} fournisseur${kpis.nbFournisseursOuverts > 1 ? "s" : ""}`,
              onClick: () => setTab("to_pay"),
              active: tab === "to_pay",
            },
            {
              label: "En retard",
              value: fmtEuro(kpis.enRetard),
              tone: "bad",
              hint: kpis.nbEnRetard
                ? `${kpis.nbEnRetard} fournisseur${kpis.nbEnRetard > 1 ? "s" : ""}`
                : undefined,
              onClick: () => setTab("late"),
              active: tab === "late",
            },
            {
              label: "Virements préparés",
              value: fmtEuro(preparedAmount),
              tone: preparedAmount > 0 ? "warn" : "default",
              hint:
                paiements.prepares.length > 0
                  ? `${paiements.prepares.length} fact. · pas encore en banque`
                  : "Aucun en attente",
              onClick: () => setTab("prepared"),
              active: tab === "prepared",
            },
            {
              label: "À 30 jours",
              value: fmtEuro(schedule.dueIn30Days),
              hint: "échéances ouvertes",
            },
          ]}
        />

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {schedule.nextFourWeeks.map((w, i) => (
            <div key={w.id} className="rounded-lg border border-border/60 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                S+{i + 1} · {w.label}
              </p>
              <p className="text-sm font-semibold tabular-nums">{fmtEuro(w.amountTtc)}</p>
              <p className="text-[11px] text-muted-foreground">
                {w.count} facture{w.count > 1 ? "s" : ""}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)_minmax(280px,320px)]">
        <section className="flex min-h-[280px] flex-col border-b border-border/70 lg:min-h-0 lg:border-b-0 lg:border-r">
          <div className="space-y-2 border-b border-border/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Fournisseurs</h2>
              <PennylaneBadge />
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nom, n° facture…"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: "all" as const, label: "Tous", count: counts.all },
                  { id: "to_pay" as const, label: "À payer", count: counts.to_pay },
                  { id: "late" as const, label: "Retard", count: counts.late },
                  { id: "prepared" as const, label: "Préparés", count: counts.prepared },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                    tab === t.id
                      ? "bg-foreground text-background"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted",
                  )}
                >
                  {t.label}
                  <span className="rounded-full bg-background/20 px-1.5 text-[10px] tabular-nums">
                    {t.count}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {list.length === 0 ? (
              <li className="p-4 text-xs text-muted-foreground">
                Aucun fournisseur pour ce filtre.
              </li>
            ) : (
              list.map((f) => {
                const active = selectedFiche?.key === f.key;
                const prepared = preparedKeys.has(f.key);
                return (
                  <li key={f.key}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSupplierKey(f.key);
                        setSelectedInvoiceId(null);
                      }}
                      className={cn(
                        "flex w-full items-start gap-2 border-b border-border/50 px-3 py-2.5 text-left transition-colors",
                        active ? "bg-primary/8" : "hover:bg-muted/40",
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="truncate text-sm font-semibold leading-snug">{f.name}</p>
                          <MoneyText
                            value={f.aPayer}
                            size="md"
                            className={f.enRetard > 0.005 ? "text-error" : undefined}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-muted-foreground">
                            {f.openCount > 0
                              ? `${f.openCount} ouverte${f.openCount > 1 ? "s" : ""}`
                              : `${f.paidCount || f.totalCount} facture${(f.paidCount || f.totalCount) > 1 ? "s" : ""}`}
                            {f.nextDue && f.aPayer > 0.005
                              ? ` · éch. ${fmtDateFr(f.nextDue) || f.nextDue}`
                              : ""}
                          </span>
                          {f.lateCount > 0 ? (
                            <StatusPill
                              label={`${f.lateCount} retard`}
                              toneClass="bg-error-subtle text-error"
                            />
                          ) : null}
                          {prepared ? (
                            <StatusPill
                              label="Virement préparé"
                              toneClass="bg-warning-subtle text-warning"
                            />
                          ) : null}
                        </div>
                      </div>
                      <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </section>

        <section className="relative hidden min-h-0 flex-col overflow-hidden bg-muted/20 lg:flex">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-card/80 px-3 py-2">
            <p className="truncate text-xs font-medium text-muted-foreground">
              {selectedInvoice?.filename ||
                selectedInvoice?.number ||
                (selectedFiche ? `Factures · ${selectedFiche.name}` : "Aperçu facture")}
            </p>
            <div className="flex items-center gap-1">
              {pdfLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
              ) : null}
              {pdfUrl ? (
                <>
                  <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
                    <a href={pdfUrl} target="_blank" rel="noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Ouvrir
                    </a>
                  </Button>
                  <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
                    <a href={pdfUrl} download target="_blank" rel="noreferrer">
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                </>
              ) : null}
            </div>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden">
            {!selectedInvoice ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Sélectionnez un fournisseur
              </div>
            ) : pdfUrl ? (
              <iframe
                title={`Facture ${selectedInvoice.number || selectedInvoice.id}`}
                src={pdfUrl}
                className="absolute inset-0 h-full w-full border-0 bg-white"
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <FileText className="h-10 w-10 text-muted-foreground/50" />
                <p className="text-sm font-medium">Aperçu PDF</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  {pdfError ||
                    (pdfLoading ? "Chargement…" : "PDF indisponible — relancez Sync Pennylane.")}
                </p>
              </div>
            )}
          </div>
        </section>

        <aside className="flex min-h-0 flex-col overflow-hidden border-t border-border/70 lg:border-l lg:border-t-0">
          {selectedFiche ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="shrink-0 space-y-3 border-b border-border/60 p-4">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Fournisseur
                  </p>
                  <h3 className="mt-0.5 text-base font-semibold leading-snug">
                    {selectedFiche.name}
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[11px] text-muted-foreground">À payer</p>
                    <MoneyText
                      value={selectedFiche.aPayer}
                      size="lg"
                      className={
                        selectedFiche.enRetard > 0.005 ? "mt-0.5 block text-error" : "mt-0.5 block"
                      }
                    />
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">En retard</p>
                    <MoneyText
                      value={selectedFiche.enRetard}
                      size="lg"
                      className="mt-0.5 block text-error"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {selectedFiche.openCount} ouverte
                  {selectedFiche.openCount > 1 ? "s" : ""}
                  {" · "}
                  {selectedFiche.totalCount} facture
                  {selectedFiche.totalCount > 1 ? "s" : ""} au total
                  {preparedKeys.has(selectedFiche.key) ? " · virement préparé" : ""}
                </p>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto">
                <p className="sticky top-0 z-[1] border-b border-border/50 bg-card px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Factures
                </p>
                <ul>
                  {supplierInvoices.map((inv) => {
                    const open = invoiceDisplayOpen(inv);
                    const archived = isSupplierArchived(inv);
                    return (
                      <li key={inv.id}>
                        <InvoiceListItem
                          active={selectedInvoice?.id === inv.id}
                          date={inv.dueDate || inv.date}
                          title={inv.number || inv.label || "Facture"}
                          subtitle={
                            archived
                              ? "Archivée"
                              : open > 0
                                ? `Reste ${fmtEuro(open)}`
                                : supplierStatusLabel(inv.status) || inv.statusLabel || "Soldée"
                          }
                          amount={inv.amountTtc ?? 0}
                          statusLabel={supplierStatusLabel(inv.status) || inv.statusLabel}
                          statusTone={supplierStatusToneClass(inv.status)}
                          onClick={() => setSelectedInvoiceId(inv.id)}
                        />
                      </li>
                    );
                  })}
                </ul>

                {selectedInvoice ? (
                  <div className="space-y-3 border-t border-border/60 p-4">
                    <MoneyText value={selectedInvoice.amountTtc ?? 0} size="xl" />
                    {(selectedInvoice.amountTva ?? 0) !== 0 ? (
                      <p className="text-xs text-muted-foreground">
                        dont {fmtEuro(selectedInvoice.amountTva ?? 0)} de TVA
                      </p>
                    ) : null}
                    <StatusPill
                      label={
                        supplierStatusLabel(selectedInvoice.status) ||
                        selectedInvoice.statusLabel ||
                        "Statut"
                      }
                      toneClass={supplierStatusToneClass(selectedInvoice.status)}
                    />
                    <div className="grid gap-3 pt-1">
                      <MetaField label="N° facture" value={selectedInvoice.number} />
                      <div className="grid grid-cols-2 gap-3">
                        <MetaField label="Émission" value={fmtDateFr(selectedInvoice.date)} />
                        <MetaField label="Échéance" value={fmtDateFr(selectedInvoice.dueDate)} />
                      </div>
                      <MetaField
                        label="Reste à payer"
                        value={fmtEuro(
                          selectedInvoice.remainingAmountTtc != null
                            ? selectedInvoice.remainingAmountTtc
                            : invoiceDisplayOpen(selectedInvoice),
                        )}
                      />
                      <MetaField label="Compte" value={selectedInvoice.accountNumber} />
                      <MetaField
                        label="Libellé"
                        value={selectedInvoice.accountLabel || selectedInvoice.label}
                      />
                    </div>
                    <div className="lg:hidden">
                      {pdfUrl ? (
                        <Button asChild className="w-full">
                          <a href={pdfUrl} target="_blank" rel="noreferrer">
                            Voir la facture PDF
                          </a>
                        </Button>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {pdfError || (pdfLoading ? "Chargement PDF…" : "PDF non disponible")}
                        </p>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              Aucun fournisseur sélectionné
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
