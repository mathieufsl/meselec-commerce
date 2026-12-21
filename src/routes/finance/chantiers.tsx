import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { AppShell, KpiStrip, Panel, amountTone } from "@/finance/components/daf/AppShell";
import { EmptyState } from "@/finance/components/daf/EmptyState";
import { RecordCard, RecordCardList, ResponsiveRecords } from "@/finance/components/daf/Mobile";
import { MoneyText, ReadableTable, StatusPill } from "@/finance/components/daf/ReadableData";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { exportChantiersCsv, exportProjectPilotageCsv } from "@/finance/lib/dafExport";
import { useDafStore } from "@/finance/lib/dafStore";
import { fmtEuro, labelMonth } from "@/finance/lib/format";
import {
  attachCaProjeteToChantiers,
  buildChantierRows,
  chantiersSummary,
  topBottomChantiers,
  type ChantierRow,
} from "@/finance/lib/chantiersEngine";
import { usePennylaneSyncWithProgress } from "@/finance/hooks/usePennylaneSyncWithProgress";
import { clientsInvoiceSearch } from "@/finance/lib/invoiceStatus";
import { buildProjectPilotageRows } from "@/finance/lib/projectedCa";
import { resumeCaProjete } from "@/finance/lib/treso/caProjete";
import { useSocietes } from "@/finance/lib/societes";
import { clientAffacture } from "@/finance/lib/treso/engine";
import { getTresoEntite, saveReglages, useTresoRevision } from "@/finance/lib/treso/tresoStore";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/finance/chantiers")({
  component: ChantiersPage,
});

function detailSearch(r: ChantierRow, status?: "late" | "upcoming" | "paid") {
  return clientsInvoiceSearch({
    client: r.code ? undefined : r.label,
    chantier: r.code || undefined,
    status,
  });
}

function ChantierDrillRow({
  r,
  amount,
  amountClassName,
  status,
}: {
  r: ChantierRow;
  amount: string;
  amountClassName?: string;
  status?: "late" | "upcoming" | "paid";
}) {
  return (
    <li>
      <Link
        to="/finance/postes/clients"
        search={detailSearch(r, status)}
        className={cn(
          "flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm transition-colors hover:border-primary/40 hover:bg-muted/40",
          status === "late" && "border-error/20 bg-error-subtle/30 hover:bg-error-subtle/50",
        )}
      >
        <span className="min-w-0 truncate font-medium text-primary underline-offset-2 group-hover:underline">
          {r.code ? `${r.code} · ` : ""}
          {r.label}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className={cn("tabular-nums", amountClassName)}>{amount}</span>
          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
        </span>
      </Link>
    </li>
  );
}

function ChantiersPage() {
  const store = useDafStore();
  const societes = useSocietes();
  const tresoRev = useTresoRevision();
  const societeCode = societes[0]?.code ?? "MESELEC";
  const reglages = useMemo(
    () => getTresoEntite(societeCode).reglages,
    // tresoRev : relecture après bascule Factor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [societeCode, tresoRev],
  );
  const [q, setQ] = useState("");
  const { busy, runSync, dialog } = usePennylaneSyncWithProgress();
  const projectRows = useMemo(
    () => buildProjectPilotageRows(store.projectedCaSnapshot),
    [store.projectedCaSnapshot],
  );
  const caResume = useMemo(
    () => resumeCaProjete(store.projectedCaSnapshot),
    [store.projectedCaSnapshot],
  );
  const rows = useMemo(
    () => attachCaProjeteToChantiers(buildChantierRows(store), projectRows),
    [store, projectRows],
  );
  const summary = useMemo(() => chantiersSummary(rows), [rows]);
  const { topCa, topRetard } = useMemo(() => topBottomChantiers(rows, 5), [rows]);

  function setClientFactorable(clientName: string, factor: boolean) {
    const name = clientName.trim();
    if (!name) return;
    const prev = getTresoEntite(societeCode).reglages;
    saveReglages(societeCode, {
      clientsAffactures: { ...prev.clientsAffactures, [name]: factor },
    });
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (r) =>
        r.label.toLowerCase().includes(needle) ||
        r.code.toLowerCase().includes(needle) ||
        r.client.toLowerCase().includes(needle),
    );
  }, [rows, q]);

  const hasCodes = rows.some((r) => r.code);

  return (
    <AppShell
      title="Chantiers"
      actions={
        <div className="flex flex-wrap gap-2">
          {projectRows.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportProjectPilotageCsv(projectRows, store.projectedCaSnapshot?.monthKey)
              }
            >
              Export production
            </Button>
          ) : null}
          <Button variant="outline" size="sm" onClick={() => exportChantiersCsv(rows)}>
            Export facturé
          </Button>
        </div>
      }
    >
      {" "}
      <div className="space-y-4">
        {projectRows.length > 0 ? (
          <Panel
            title={`Production · ${labelMonth(store.projectedCaSnapshot!.monthKey)}`}
            bodyClassName="p-0"
          >
            <div className="grid grid-cols-2 border-b border-border/60 sm:grid-cols-4">
              <div className="px-4 py-3">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  CA signé HT
                </p>
                <MoneyText
                  value={projectRows.reduce((sum, row) => sum + (row.caSigneHt ?? 0), 0)}
                  size="lg"
                />
              </div>
              <div className="border-l px-4 py-3">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Reste à facturer
                </p>
                <MoneyText
                  value={projectRows.reduce((sum, row) => sum + (row.resteAFacturerHt ?? 0), 0)}
                  size="lg"
                />
              </div>
              <div className="border-l px-4 py-3">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  CA projeté ce mois
                </p>
                <MoneyText
                  value={projectRows.reduce((sum, row) => sum + row.caProjeteMoisHt, 0)}
                  size="lg"
                />
              </div>
              <div className="border-l px-4 py-3">
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Coût prévu ce mois
                </p>
                <MoneyText
                  value={projectRows.reduce((sum, row) => sum + row.coutMois, 0)}
                  size="lg"
                />
              </div>
            </div>
            <ReadableTable
              rows={projectRows}
              columns={[
                {
                  id: "project",
                  header: "Affaire",
                  cell: (row) => (
                    <div className="min-w-[180px]">
                      <p className="font-medium">{row.label}</p>
                      <p className="text-[11px] text-muted-foreground">{row.client}</p>
                    </div>
                  ),
                },
                {
                  id: "status",
                  header: "Statut",
                  cell: (row) => (
                    <StatusPill
                      label={row.statut || "Inconnu"}
                      toneClass="bg-muted text-muted-foreground"
                    />
                  ),
                },
                {
                  id: "factorable",
                  header: "Encaissement",
                  cell: (row) => {
                    const name = row.client.trim();
                    if (!name) {
                      return (
                        <span className="text-[11px] text-muted-foreground">Sans client</span>
                      );
                    }
                    const factor = clientAffacture(name, reglages);
                    const erpHint =
                      row.factorable === true
                        ? "ERP : factorisable"
                        : row.factorable === false
                          ? "ERP : non factorisable"
                          : null;
                    return (
                      <div className="space-y-1">
                        <div className="inline-flex rounded-md bg-muted p-0.5">
                          <button
                            type="button"
                            className={cn(
                              "rounded px-2 py-0.5 text-[11px] font-medium",
                              !factor ? "bg-card shadow-sm" : "text-muted-foreground",
                            )}
                            onClick={() => setClientFactorable(name, false)}
                          >
                            Banque
                          </button>
                          <button
                            type="button"
                            className={cn(
                              "rounded px-2 py-0.5 text-[11px] font-medium",
                              factor
                                ? "bg-card text-[#7c3aed] shadow-sm"
                                : "text-muted-foreground",
                            )}
                            onClick={() => setClientFactorable(name, true)}
                          >
                            Factor
                          </button>
                        </div>
                        {erpHint ? (
                          <p className="text-[10px] text-muted-foreground">{erpHint}</p>
                        ) : null}
                      </div>
                    );
                  },
                },
                {
                  id: "signed",
                  header: "Signé HT",
                  align: "right",
                  cell: (row) =>
                    row.caSigneHt != null ? <MoneyText value={row.caSigneHt} /> : null,
                },
                {
                  id: "invoiced",
                  header: "Facturé HT",
                  align: "right",
                  cell: (row) =>
                    row.caFactureHt != null ? <MoneyText value={row.caFactureHt} /> : null,
                },
                {
                  id: "remaining",
                  header: "Reste à facturer",
                  align: "right",
                  cell: (row) =>
                    row.resteAFacturerHt != null ? (
                      <MoneyText value={row.resteAFacturerHt} />
                    ) : null,
                },
                {
                  id: "projected",
                  header: "Projeté mois",
                  align: "right",
                  cell: (row) => <MoneyText value={row.caProjeteMoisHt} />,
                },
                {
                  id: "target-margin",
                  header: "Marge cible",
                  align: "right",
                  hideIfEmpty: (row) => row.margeCibleHt,
                  cell: (row) =>
                    row.margeCibleHt != null ? (
                      <MoneyText
                        value={row.margeCibleHt}
                        className={row.margeCibleHt < 0 ? "text-error" : "text-success"}
                      />
                    ) : null,
                },
              ]}
            />
            <p className="border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">
              Marge cible = CA signé − coût cible du dernier chiffrage. Banque / Factor s’applique à
              toutes les factures du client en trésorerie
              {store.projectedCaSnapshot?.rows.some((r) => r.factorable != null)
                ? " (prérempli depuis le flag factorisable Suivi si fourni)."
                : " — le flag factorisable pourra venir de Suivi à la prochaine sync."}
            </p>
          </Panel>
        ) : (
          <Panel
            title="Production et marge"
            actions={
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void runSync([societeCode], { mode: "light", sources: ["chantiers"] })}
              >
                {busy ? "Sync…" : "Sync CA projeté"}
              </Button>
            }
          >
            <p className="text-xs text-muted-foreground">
              Aucun snapshot de production disponible. Lancez « Sync CA projeté » (ou Actualiser le
              mois dans Suivi puis resync) pour charger le CA projeté.
            </p>
          </Panel>
        )}

        <KpiStrip
          items={[
            { label: "Affaires", value: String(summary.count) },
            { label: "CA facturé TTC", value: fmtEuro(summary.caFactureTtc) },
            {
              label: caResume ? `CA projeté ${labelMonth(caResume.monthKey)}` : "CA projeté HT",
              value: fmtEuro(caResume?.caProjeteMoisHt ?? summary.caProjeteMoisHt),
            },
            {
              label: "Impayé",
              value: fmtEuro(summary.impayeTtc),
              tone: summary.impayeTtc > 0 ? "warn" : "good",
            },
            {
              label: "En retard",
              value: fmtEuro(summary.enRetardTtc),
              tone: summary.enRetardTtc > 0 ? "bad" : "good",
              to: "/finance/postes/clients",
              search: clientsInvoiceSearch({ status: "late" }),
            },
            { label: "Encaissé", value: fmtEuro(summary.encaisseTtc) },
          ]}
        />

        {!hasCodes ? (
          <p className="text-xs text-muted-foreground">
            Regroupement par client (n° chantier absents dans Pennylane pour l’instant). Cliquez une
            ligne pour ouvrir les factures.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Cliquez une ligne pour ouvrir le détail des factures.
          </p>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Top CA facturé">
            <ul className="space-y-1.5">
              {topCa.map((r) => (
                <ChantierDrillRow key={r.key} r={r} amount={fmtEuro(r.caFactureTtc)} />
              ))}
              {!topCa.length ? (
                <li className="text-xs text-muted-foreground">Aucune donnée</li>
              ) : null}
            </ul>
          </Panel>
          <Panel title="Top retard">
            <ul className="space-y-1.5">
              {topRetard.map((r) => (
                <ChantierDrillRow
                  key={r.key}
                  r={r}
                  amount={fmtEuro(r.enRetardTtc)}
                  amountClassName={amountTone(-1)}
                  status="late"
                />
              ))}
              {!topRetard.length ? (
                <li className="text-xs text-muted-foreground">Aucun retard</li>
              ) : null}
            </ul>
          </Panel>
        </div>

        <Panel
          title={`Liste (${filtered.length})`}
          actions={
            <Input
              className="h-8 w-44 text-xs"
              placeholder="Rechercher…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          }
          bodyClassName="p-3 sm:p-4"
        >
          {filtered.length === 0 ? (
            <EmptyState
              title="Aucun chantier / client"
              description="Importez les factures via Sync Pennylane."
              actionLabel="Réglages"
              actionTo="/finance/reglages"
            />
          ) : (
            <ResponsiveRecords
              cards={
                <RecordCardList>
                  {filtered.map((r) => (
                    <Link
                      key={r.key}
                      to="/finance/postes/clients"
                      search={detailSearch(r)}
                      className="block rounded-xl transition-colors hover:bg-muted/30"
                    >
                      <RecordCard
                        title={r.label}
                        subtitle={r.code || r.client}
                        amount={fmtEuro(r.caFactureTtc)}
                        amountLabel="CA TTC"
                        fields={[
                          { label: "Factures", value: String(r.invoiceCount) },
                          { label: "CA projeté", value: fmtEuro(r.caProjeteMoisHt) },
                          { label: "Impayé", value: fmtEuro(r.impayeTtc) },
                          { label: "Retard", value: fmtEuro(r.enRetardTtc) },
                          { label: "Encaissé", value: fmtEuro(r.encaisseTtc) },
                        ]}
                      />
                    </Link>
                  ))}
                </RecordCardList>
              }
              table={
                <Table>
                  <TableHeader>
                    <TableRow className="text-[11px]">
                      <TableHead>Code</TableHead>
                      <TableHead>Affaire / client</TableHead>
                      <TableHead className="text-right">Factures</TableHead>
                      <TableHead className="text-right">CA HT</TableHead>
                      <TableHead className="text-right">CA projeté</TableHead>
                      <TableHead className="text-right">CA TTC</TableHead>
                      <TableHead className="text-right">Impayé</TableHead>
                      <TableHead className="text-right">Retard</TableHead>
                      <TableHead className="text-right">Encaissé</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((r) => (
                      <TableRow key={r.key} className="group">
                        <TableCell className="whitespace-nowrap text-xs">{r.code}</TableCell>
                        <TableCell className="min-w-[160px] font-medium">
                          <Link
                            to="/finance/postes/clients"
                            search={detailSearch(r)}
                            className="text-primary hover:underline"
                          >
                            {r.label}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{r.invoiceCount}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtEuro(r.caFactureHt)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtEuro(r.caProjeteMoisHt)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtEuro(r.caFactureTtc)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtEuro(r.impayeTtc)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right tabular-nums",
                            r.enRetardTtc > 0 && "text-error font-medium",
                          )}
                        >
                          {r.enRetardTtc > 0 ? (
                            <Link
                              to="/finance/postes/clients"
                              search={detailSearch(r, "late")}
                              className="hover:underline"
                            >
                              {fmtEuro(r.enRetardTtc)}
                            </Link>
                          ) : (
                            fmtEuro(r.enRetardTtc)
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtEuro(r.encaisseTtc)}
                        </TableCell>
                        <TableCell>
                          <Link
                            to="/finance/postes/clients"
                            search={detailSearch(r)}
                            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                          >
                            Factures
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              }
            />
          )}
        </Panel>
      </div>
      {dialog}
    </AppShell>
  );
}
