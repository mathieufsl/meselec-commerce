import { KpiStrip, Panel, StickyTable, amountTone } from "@/finance/components/daf/AppShell";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { getPnlBudgetMonths, PNL_MONTH_LABELS } from "@/finance/data/pnlTemplate";
import { removeWithUndo } from "@/finance/lib/dafDestructiveActions";
import { setDafStore, useDafStore } from "@/finance/lib/dafStore";
import { currentMonthKey, fmtEuro, fmtPct, labelMonth, uid } from "@/finance/lib/format";
import { buildPnLReportForStore } from "@/finance/lib/dafPipeline";
import { buildTresoForecast } from "@/finance/lib/tresoForecast";
import type { CostKillingLever } from "@/finance/lib/dafTypes";
import { cn } from "@/lib/utils";

export function AnalytiquePnlTcdView() {
  const store = useDafStore();
  const months = getPnlBudgetMonths(store.settings);
  const { lines } = buildPnLReportForStore(store, months);

  const categoryMap = new Map<string, number[]>();
  for (const line of lines) {
    if (line.kind !== "detail" || line.level !== 1 || !line.category) continue;
    if (!categoryMap.has(line.category)) {
      categoryMap.set(
        line.category,
        months.map((m) => line.planned[m] ?? 0),
      );
    } else {
      const vals = categoryMap.get(line.category)!;
      months.forEach((m, i) => {
        vals[i] = (vals[i] ?? 0) + (line.planned[m] ?? 0);
      });
    }
  }
  const tcdRows = Array.from(categoryMap.entries()).map(([cat, values]) => ({ cat, values }));

  return (
    <div className="space-y-3">
      <Panel title="P&L TCD — agrégat Forecast par catégorie pilotage">
        <StickyTable maxHeight="min(60vh, 560px)">
          <Table>
            <TableHeader>
              <TableRow className="text-[11px]">
                <TableHead>Catégorie</TableHead>
                {months.map((m) => (
                  <TableHead key={m} className="text-right">
                    {PNL_MONTH_LABELS[m]}
                  </TableHead>
                ))}
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tcdRows.map((row) => (
                <TableRow key={row.cat} className="text-[12px]">
                  <TableCell className="font-medium">{row.cat}</TableCell>
                  {row.values.map((v, i) => (
                    <TableCell key={months[i]} className="text-right tabular-nums">
                      {fmtEuro(v)}
                    </TableCell>
                  ))}
                  <TableCell className="text-right font-semibold tabular-nums">
                    {fmtEuro(row.values.reduce((a, b) => a + b, 0))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </StickyTable>
      </Panel>
    </div>
  );
}

export function AnalytiqueTresoTcdView() {
  const store = useDafStore();
  const forecast = buildTresoForecast(store, 6);
  const tresoTcd = [
    { label: "Encaissements", values: forecast.map((r) => r.encaissements) },
    { label: "Décaiss. exploit.", values: forecast.map((r) => r.opex) },
    { label: "Prélèvements", values: forecast.map((r) => r.prelevements) },
    { label: "Social", values: forecast.map((r) => r.social) },
    { label: "CCA net", values: forecast.map((r) => r.ccaNet) },
    { label: "Solde fin", values: forecast.map((r) => r.closing) },
  ];

  return (
    <div className="space-y-3">
      <Panel title="Tréso TCD — flux par nature">
        <StickyTable>
          <Table>
            <TableHeader>
              <TableRow className="text-[11px]">
                <TableHead>Nature</TableHead>
                {forecast.map((r) => (
                  <TableHead key={r.monthKey} className="text-right">
                    {labelMonth(r.monthKey)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {tresoTcd.map((row) => (
                <TableRow key={row.label} className="text-[12px]">
                  <TableCell className="font-medium">{row.label}</TableCell>
                  {row.values.map((v, i) => (
                    <TableCell
                      key={forecast[i]?.monthKey ?? i}
                      className={cn("text-right tabular-nums", amountTone(v))}
                    >
                      {fmtEuro(v)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </StickyTable>
      </Panel>
    </div>
  );
}

export function AnalytiqueAtterrissageView() {
  const store = useDafStore();
  const forecast = buildTresoForecast(store, 6);
  const saving = store.costKillingLevers
    .filter((l) => l.active)
    .reduce((s, l) => s + l.expectedMonthlySaving, 0);

  function addLever() {
    const lever: CostKillingLever = {
      id: uid(),
      leverName: "Nouveau levier",
      accountLabel: "Cl.62",
      reductionPercent: 0.1,
      expectedMonthlySaving: 500,
      active: true,
    };
    setDafStore((s) => ({ ...s, costKillingLevers: [...s.costKillingLevers, lever] }));
  }

  return (
    <div className="space-y-3">
      <KpiStrip
        items={[
          { label: "Économie / mois", value: fmtEuro(saving), tone: "good" },
          { label: "Économie S2 (×6)", value: fmtEuro(saving * 6) },
          {
            label: "Solde M+2 après rédux",
            value: fmtEuro(forecast[2]?.afterCostKilling ?? 0),
          },
        ]}
      />

      <Panel
        title="Leviers cost-killing"
        actions={
          <Button size="sm" className="h-7 text-xs" onClick={addLever}>
            Ajouter levier
          </Button>
        }
      >
        <Table>
          <TableHeader>
            <TableRow className="text-[11px]">
              <TableHead>Actif</TableHead>
              <TableHead>Poste</TableHead>
              <TableHead>Classe</TableHead>
              <TableHead className="text-right">% rédux</TableHead>
              <TableHead className="text-right">Économie / mois</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {store.costKillingLevers.map((l) => (
              <TableRow key={l.id} className="text-[12px]">
                <TableCell>
                  <Switch
                    checked={l.active}
                    onCheckedChange={(checked) =>
                      setDafStore((s) => ({
                        ...s,
                        costKillingLevers: s.costKillingLevers.map((x) =>
                          x.id === l.id ? { ...x, active: checked } : x,
                        ),
                      }))
                    }
                  />
                </TableCell>
                <TableCell>
                  <Input
                    className="h-7 text-xs"
                    value={l.leverName}
                    onChange={(e) =>
                      setDafStore((s) => ({
                        ...s,
                        costKillingLevers: s.costKillingLevers.map((x) =>
                          x.id === l.id ? { ...x, leverName: e.target.value } : x,
                        ),
                      }))
                    }
                  />
                </TableCell>
                <TableCell>{l.accountLabel}</TableCell>
                <TableCell className="text-right">{fmtPct(l.reductionPercent)}</TableCell>
                <TableCell>
                  <Input
                    className="h-7 text-right text-xs"
                    type="number"
                    value={l.expectedMonthlySaving}
                    onChange={(e) =>
                      setDafStore((s) => ({
                        ...s,
                        costKillingLevers: s.costKillingLevers.map((x) =>
                          x.id === l.id
                            ? { ...x, expectedMonthlySaving: Number(e.target.value) || 0 }
                            : x,
                        ),
                      }))
                    }
                  />
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() =>
                      removeWithUndo(
                        "Levier",
                        (s) => s.costKillingLevers,
                        (s, next) => ({ ...s, costKillingLevers: next }),
                        (x) => x.id === l.id,
                      )
                    }
                  >
                    Suppr.
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>

      <Panel title="Bridge tréso avant / après">
        <Table>
          <TableHeader>
            <TableRow className="text-[11px]">
              <TableHead>Mois</TableHead>
              <TableHead className="text-right">Forecast</TableHead>
              <TableHead className="text-right">Après réductions</TableHead>
              <TableHead className="text-right">Écart</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {forecast.map((r) => (
              <TableRow key={r.monthKey} className="text-[12px]">
                <TableCell>{labelMonth(r.monthKey)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtEuro(r.closing)}</TableCell>
                <TableCell className="text-right tabular-nums text-[var(--daf-good)]">
                  {fmtEuro(r.afterCostKilling)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {fmtEuro(r.afterCostKilling - r.closing)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Panel>
    </div>
  );
}

export function AnalytiqueSimulationView() {
  const store = useDafStore();
  const forecast = buildTresoForecast(store, 6);

  return (
    <div className="space-y-3">
      <Panel title="Simulation trésorerie — figée vs dynamique">
        <Table>
          <TableHeader>
            <TableRow className="text-[11px]">
              <TableHead>Mois</TableHead>
              <TableHead className="text-right">Tréso figée (réf.)</TableHead>
              <TableHead className="text-right">Tréso dynamique</TableHead>
              <TableHead className="text-right">Écart</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {forecast.map((r) => {
              const frozen =
                store.tresoFrozenRef.find((f) => f.monthKey === r.monthKey)?.amount ?? r.closing;
              const gap = r.closing - frozen;
              return (
                <TableRow key={r.monthKey} className="text-[12px]">
                  <TableCell>{labelMonth(r.monthKey)}</TableCell>
                  <TableCell className="p-1">
                    <Input
                      className="h-7 text-right text-xs"
                      type="number"
                      value={frozen}
                      onChange={(e) => {
                        const amount = Number(e.target.value) || 0;
                        setDafStore((s) => {
                          const exists = s.tresoFrozenRef.find((f) => f.monthKey === r.monthKey);
                          if (exists) {
                            return {
                              ...s,
                              tresoFrozenRef: s.tresoFrozenRef.map((f) =>
                                f.monthKey === r.monthKey ? { ...f, amount } : f,
                              ),
                            };
                          }
                          return {
                            ...s,
                            tresoFrozenRef: [...s.tresoFrozenRef, { monthKey: r.monthKey, amount }],
                          };
                        });
                      }}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmtEuro(r.closing)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", amountTone(gap))}>
                    {fmtEuro(gap)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Panel>
      <p className="text-[11px] text-[var(--daf-muted)]">
        Mois courant de référence : {labelMonth(currentMonthKey())}
      </p>
    </div>
  );
}
