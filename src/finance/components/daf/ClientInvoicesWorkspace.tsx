import { useEffect, useMemo, useRef, useState } from "react";
import { Link, getRouteApi } from "@tanstack/react-router";
import {
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  LayoutList,
  Loader2,
  Search,
  Table2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/finance/components/daf/EmptyState";
import { EmissionPeriodPicker } from "@/finance/components/daf/EmissionPeriodPicker";
import { PennylaneBadge } from "@/finance/components/daf/DataSourceStyles";
import { KpiStrip } from "@/finance/components/daf/AppShell";
import { InvoiceListItem, MetaField, MoneyText, StatusPill } from "@/finance/components/daf/ReadableData";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { buildCollectionCalendar, buildDso } from "@/finance/lib/dsoCalculation";
import { useCompanySelection } from "@/finance/lib/companySelection";
import type { ClientInvoice, ClientInvoiceOverride, DafStore } from "@/finance/lib/dafTypes";
import { useDafStore, setDafStore } from "@/finance/lib/dafStore";
import { fetchPennylaneBridge } from "@/finance/lib/erpBridge";
import { fmtDateFr, fmtEuro } from "@/finance/lib/format";
import { clientsInvoiceSearch, invoiceMatchesClientsFilter } from "@/finance/lib/invoiceStatus";
import {
  kpisRecouvrement,
  montantDehors,
  vueRecouvrement,
  type ModeEncaissement,
  type VueRecouvrement,
} from "@/finance/lib/recouvrement";
import {
  candidatsVirementFactor,
  meilleurVirementFactor,
} from "@/finance/lib/treso/avanceFactorBanque";
import { isoToday } from "@/finance/lib/treso/dates";
import { getTresoEntite, saveReglages, useTresoRevision } from "@/finance/lib/treso/tresoStore";
import { cn } from "@/lib/utils";

const clientsRoute = getRouteApi("/finance/postes/clients");

/** Bentin ~47 k€ : seule facture factor à laisser sans acompte déjà perçu. */
function estBentin47k(inv: ClientInvoice): boolean {
  const client = (inv.client || "").toLocaleUpperCase("fr");
  if (!client.includes("BENTIN")) return false;
  const ttc = inv.amountTtc ?? 0;
  return ttc >= 40_000 && ttc <= 55_000;
}

const BULK_AVANCE_FACTOR_KEY = "meselec:bulk-avance-factor-sauf-bentin-47k-v1";

type StatusTab = "all" | "dehors" | "chase" | "factor" | "upcoming";
type ViewMode = "liste" | "tableau";

type RecouvrementRow = VueRecouvrement & {
  id: string;
  expectedDate: string | null;
  note: string | null;
  dateEnc: string | null;
};

function dateEncaissement(v: VueRecouvrement, expectedDate: string | null): string | null {
  if (expectedDate) return expectedDate;
  if (v.mode === "factor" && v.dateLiberationEstimee) return v.dateLiberationEstimee;
  return v.echeance;
}

function encaissementSource(r: RecouvrementRow): string | null {
  if (r.expectedDate) return "terrain";
  if (r.mode === "factor" && r.dateLiberationEstimee) return "libération factor";
  if (r.echeance) return "échéance";
  return null;
}

function invoicePennylaneId(inv: ClientInvoice): string | undefined {
  if (inv.pennylaneId) return inv.pennylaneId;
  if (inv.id.includes(":")) return inv.id.split(":").pop();
  return inv.id;
}

function invoiceSocieteCode(inv: ClientInvoice, fallback?: string): string | undefined {
  if (inv.societeCode) return inv.societeCode;
  if (inv.id.includes(":")) return inv.id.split(":")[0];
  return fallback;
}

function matchesTab(v: VueRecouvrement, tab: StatusTab): boolean {
  if (tab === "all") return true;
  if (tab === "dehors") return montantDehors(v) > 0.5;
  if (tab === "chase") return v.statut === "en_retard_client";
  // Onglet Factor : tout mode factor encore ouvert (y compris à venir affacturé).
  if (tab === "factor") return v.mode === "factor" && v.statut !== "soldee";
  if (tab === "upcoming") return v.statut === "a_venir";
  return true;
}

function tabFromSearch(status: string | undefined): StatusTab {
  if (status === "dehors") return "dehors";
  if (status === "late" || status === "chase") return "chase";
  if (status === "factor") return "factor";
  if (status === "upcoming") return "upcoming";
  return "all";
}

function statusForTab(
  tab: StatusTab,
): "late" | "upcoming" | "factor" | "chase" | "dehors" | undefined {
  if (tab === "all") return undefined;
  if (tab === "dehors") return "dehors";
  if (tab === "chase") return "chase";
  if (tab === "factor") return "factor";
  return "upcoming";
}

export function ClientInvoicesWorkspace() {
  const store = useDafStore();
  const tresoRev = useTresoRevision();
  const search = clientsRoute.useSearch();
  const navigate = clientsRoute.useNavigate();
  const { primarySociete, isConsolidated } = useCompanySelection();
  const [listQuery, setListQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("liste");
  const [tableSheetOpen, setTableSheetOpen] = useState(false);
  const [kpisCollapsed, setKpisCollapsed] = useState(false);
  const [datesOpen, setDatesOpen] = useState(false);
  /** Ids cochés dans la vue tableau pour sommer À encaisser / TTC. */
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  /** Afficher les factures marquées « exclue » (masquées du cash par défaut). */
  const [showExclues, setShowExclues] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const issuedFromInputRef = useRef<HTMLInputElement>(null);

  const fallbackSociete = isConsolidated ? undefined : primarySociete.code;
  const collections = useMemo(() => buildCollectionCalendar(store), [store]);
  const dso = useMemo(() => buildDso(store), [store]);
  /** Tableau : soldées masquées par défaut (open=0 pour les réafficher). */
  const hideSoldees =
    search.open === "1" || (viewMode === "tableau" && search.open !== "0");

  const baseFiltered = useMemo(
    () => store.clientInvoices.filter((inv) => invoiceMatchesClientsFilter(inv, search)),
    [store.clientInvoices, search],
  );

  // One-shot : avance factor reçue partout sauf Bentin ~47 k€.
  useEffect(() => {
    if (store.clientInvoices.length === 0) return;
    try {
      if (localStorage.getItem(BULK_AVANCE_FACTOR_KEY)) return;
    } catch {
      return;
    }
    const today = isoToday();
    setDafStore((s) => {
      const next = { ...(s.clientInvoiceOverrides ?? {}) };
      let changed = 0;
      for (const inv of s.clientInvoices) {
        if (estBentin47k(inv)) continue;
        const prev = next[inv.id];
        const v = vueRecouvrement(inv, {
          forceMode: prev?.modeEncaissement ?? null,
          avanceFactorRecue: prev?.avanceFactorRecue === true,
          depotFactorLe: prev?.depotFactorLe ?? null,
        });
        if (v.mode !== "factor" || v.statut === "soldee") continue;
        if (prev?.avanceFactorRecue) continue;
        next[inv.id] = {
          ...prev,
          avanceFactorRecue: true,
          depotFactorLe: prev?.depotFactorLe ?? today,
        };
        changed += 1;
      }
      if (!changed) return s;
      try {
        localStorage.setItem(BULK_AVANCE_FACTOR_KEY, String(changed));
      } catch {
        /* ignore */
      }
      return { ...s, clientInvoiceOverrides: next };
    });
  }, [store.clientInvoices.length]);

  const vues = useMemo(
    () =>
      baseFiltered.map((inv) => {
        const ov = store.clientInvoiceOverrides?.[inv.id];
        return vueRecouvrement(inv, {
          forceMode: ov?.modeEncaissement ?? null,
          avanceFactorRecue: ov?.avanceFactorRecue === true,
          depotFactorLe: ov?.depotFactorLe ?? null,
        });
      }),
    // tresoRev : relecture clientsAffactures (banque/factor) après bascule réglages.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tresoRev force refresh
    [baseFiltered, store.clientInvoiceOverrides, tresoRev],
  );

  const nbExclues = useMemo(() => {
    let n = 0;
    for (const v of vues) {
      if (store.clientInvoiceOverrides?.[v.inv.id]?.exclu) n += 1;
    }
    return n;
  }, [vues, store.clientInvoiceOverrides]);

  /** KPIs / onglets : hors factures exclues (sauf si on les réaffiche). */
  const vuesActives = useMemo(
    () =>
      showExclues
        ? vues
        : vues.filter((v) => !store.clientInvoiceOverrides?.[v.inv.id]?.exclu),
    [vues, showExclues, store.clientInvoiceOverrides],
  );

  const kpis = useMemo(() => kpisRecouvrement(vuesActives), [vuesActives]);

  const counts = useMemo(() => {
    let dehors = 0;
    let chase = 0;
    let factor = 0;
    let upcoming = 0;
    for (const v of vuesActives) {
      if (montantDehors(v) > 0.5) dehors += 1;
      if (v.statut === "en_retard_client") chase += 1;
      if (v.mode === "factor" && v.statut !== "soldee") factor += 1;
      if (v.statut === "a_venir") upcoming += 1;
    }
    return { all: vuesActives.length, dehors, chase, factor, upcoming };
  }, [vuesActives]);

  const statusTab = tabFromSearch(search.status);

  const list = useMemo(() => {
    const needle = listQuery.trim().toLowerCase();
    return vuesActives
      .filter((v) => {
        if (!matchesTab(v, statusTab)) return false;
        if (search.mode && v.mode !== search.mode) return false;
        if (hideSoldees && v.statut === "soldee") return false;
        if (search.encFrom || search.encTo) {
          const ov = store.clientInvoiceOverrides?.[v.inv.id];
          const dateEnc = dateEncaissement(v, ov?.expectedDate?.slice(0, 10) || null);
          if (search.encFrom && (!dateEnc || dateEnc < search.encFrom)) return false;
          if (search.encTo && (!dateEnc || dateEnc > search.encTo)) return false;
        }
        if (!needle) return true;
        const inv = v.inv;
        return (
          (inv.client || "").toLowerCase().includes(needle) ||
          (inv.number || "").toLowerCase().includes(needle) ||
          (inv.chantierCode || "").toLowerCase().includes(needle) ||
          (inv.product || "").toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => {
        // Priorité : à relancer client, puis factor en retard, puis reste
        const rank = (v: VueRecouvrement) => {
          if (v.statut === "en_retard_client") return 0;
          if (v.statut === "a_deposer_factor") return 1;
          if (v.statut === "a_relancer_factor") return 2;
          if (v.statut === "retenue_a_liberer") return 3;
          if (v.statut === "partiel_factor") return 4;
          if (v.statut === "a_venir") return 5;
          return 6;
        };
        const d = rank(a) - rank(b);
        if (d !== 0) return d;
        return (b.echeance || b.inv.date || "").localeCompare(a.echeance || a.inv.date || "");
      });
  }, [
    vuesActives,
    listQuery,
    statusTab,
    search.mode,
    search.encFrom,
    search.encTo,
    hideSoldees,
    store.clientInvoiceOverrides,
  ]);

  const tableRows = useMemo<RecouvrementRow[]>(() => {
    const rows = list.map((v) => {
      const ov = store.clientInvoiceOverrides?.[v.inv.id];
      const expectedDate = ov?.expectedDate?.slice(0, 10) || null;
      return {
        ...v,
        id: v.inv.id,
        expectedDate,
        note: ov?.note?.trim() || null,
        dateEnc: dateEncaissement(v, expectedDate),
      };
    });
    return rows.sort((a, b) => {
      const da = a.dateEnc || "9999";
      const db = b.dateEnc || "9999";
      if (da !== db) return da.localeCompare(db);
      return (b.aEncaisserNous || 0) - (a.aEncaisserNous || 0);
    });
  }, [list, store.clientInvoiceOverrides]);

  const tableTotals = useMemo(() => {
    let aEncaisser = 0;
    let ttc = 0;
    let encaisse = 0;
    for (const r of tableRows) {
      aEncaisser += r.aEncaisserNous;
      ttc += r.totalTtc;
      encaisse += r.dejaEncaisse;
    }
    return { aEncaisser, ttc, encaisse, count: tableRows.length };
  }, [tableRows]);

  const visibleIdSet = useMemo(() => new Set(tableRows.map((r) => r.id)), [tableRows]);

  useEffect(() => {
    setCheckedIds((prev) => {
      const next = prev.filter((id) => visibleIdSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [visibleIdSet]);

  const checkedSet = useMemo(() => new Set(checkedIds), [checkedIds]);

  const selectionTotals = useMemo(() => {
    if (checkedIds.length === 0) return null;
    let aEncaisser = 0;
    let ttc = 0;
    let n = 0;
    for (const r of tableRows) {
      if (!checkedSet.has(r.id)) continue;
      aEncaisser += r.aEncaisserNous;
      ttc += r.totalTtc;
      n += 1;
    }
    return { aEncaisser, ttc, count: n };
  }, [tableRows, checkedIds, checkedSet]);

  const allVisibleChecked =
    tableRows.length > 0 && tableRows.every((r) => checkedSet.has(r.id));
  const someVisibleChecked = tableRows.some((r) => checkedSet.has(r.id));

  function toggleChecked(id: string) {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function toggleCheckAllVisible() {
    if (allVisibleChecked) {
      setCheckedIds((prev) => prev.filter((id) => !visibleIdSet.has(id)));
      return;
    }
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const r of tableRows) next.add(r.id);
      return [...next];
    });
  }

  const selectedId = search.invoice;
  const selectedVue = useMemo(
    () => list.find((v) => v.inv.id === selectedId) ?? list[0] ?? null,
    [list, selectedId],
  );
  const selected = selectedVue?.inv ?? null;

  useEffect(() => {
    if (!list.length) return;
    if (selectedId && list.some((v) => v.inv.id === selectedId)) return;
    const firstId = list[0]?.inv.id;
    if (!firstId) return;
    void navigate({
      search: (prev) => ({ ...prev, invoice: firstId }),
      replace: true,
    });
  }, [list, selectedId, navigate]);

  useEffect(() => {
    let cancelled = false;
    async function loadPdf(inv: ClientInvoice) {
      setPdfError(null);
      setPdfUrl(inv.publicFileUrl ?? null);
      const pennylaneId = invoicePennylaneId(inv);
      const societe = invoiceSocieteCode(inv, fallbackSociete);
      if (!pennylaneId || !societe) {
        if (!inv.publicFileUrl) {
          setPdfError("PDF indisponible (re-sync Pennylane ou société manquante).");
        }
        return;
      }
      setPdfLoading(true);
      try {
        const fresh = await fetchPennylaneBridge<Record<string, unknown>>(
          "client-invoice",
          { id: pennylaneId },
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
        else if (!inv.publicFileUrl) setPdfError("Aucun PDF sur cette facture Pennylane.");
      } catch (err) {
        if (cancelled) return;
        if (!inv.publicFileUrl) {
          setPdfError(err instanceof Error ? err.message : "Impossible de charger le PDF.");
        }
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    }
    if (selected) void loadPdf(selected);
    else {
      setPdfUrl(null);
      setPdfError(null);
      setPdfLoading(false);
    }
    return () => {
      cancelled = true;
    };
  }, [selected, fallbackSociete]);

  function selectInvoice(id: string) {
    void navigate({
      search: (prev) => ({ ...prev, invoice: id }),
      replace: true,
    });
  }

  function searchBase(extra: Parameters<typeof clientsInvoiceSearch>[0] = {}) {
    return clientsInvoiceSearch({
      client: search.client,
      chantier: search.chantier,
      dueMonth: search.dueMonth,
      dueFrom: search.dueFrom,
      dueTo: search.dueTo,
      issuedFrom: search.issuedFrom,
      issuedTo: search.issuedTo,
      encFrom: search.encFrom,
      encTo: search.encTo,
      mode: search.mode,
      open: search.open,
      status: search.status,
      invoice: search.invoice,
      ...extra,
    });
  }

  function focusIssuedCustomDates() {
    setDatesOpen(true);
    requestAnimationFrame(() => {
      issuedFromInputRef.current?.focus();
      issuedFromInputRef.current?.showPicker?.();
    });
  }

  function setStatusTab(tab: StatusTab) {
    void navigate({
      search: () => searchBase({ status: statusForTab(tab), invoice: undefined }),
      replace: true,
    });
  }

  function patchSearch(patch: Parameters<typeof clientsInvoiceSearch>[0]) {
    void navigate({
      search: () => searchBase(patch),
      replace: true,
    });
  }

  function patchOverride(invId: string, patch: Partial<ClientInvoiceOverride>, clearKeys: (keyof ClientInvoiceOverride)[] = []) {
    setDafStore((s) => {
      const prev = s.clientInvoiceOverrides?.[invId] ?? {};
      const next: ClientInvoiceOverride = { ...prev, ...patch };
      for (const key of clearKeys) delete next[key];
      if (
        !next.expectedDate &&
        !next.note &&
        !next.modeEncaissement &&
        !next.avanceFactorRecue &&
        !next.depotFactorLe &&
        !next.exclu
      ) {
        const { [invId]: _, ...rest } = s.clientInvoiceOverrides ?? {};
        return { ...s, clientInvoiceOverrides: rest };
      }
      return {
        ...s,
        clientInvoiceOverrides: {
          ...(s.clientInvoiceOverrides ?? {}),
          [invId]: next,
        },
      };
    });
  }

  /** Banque/Factor = réglages tréso « clients affacturés » (toutes les factures du client). */
  function setClientModeEncaissement(inv: ClientInvoice, mode: ModeEncaissement) {
    const name = (inv.client || "").trim();
    const code = invoiceSocieteCode(inv, fallbackSociete) ?? "MESELEC";
    if (name) {
      const prev = getTresoEntite(code).reglages;
      saveReglages(code, {
        clientsAffactures: { ...prev.clientsAffactures, [name]: mode === "factor" },
      });
    }
    patchOverride(inv.id, {}, ["modeEncaissement"]);
  }

  const hasDateFilters = Boolean(
    search.dueFrom ||
      search.dueTo ||
      search.issuedFrom ||
      search.issuedTo ||
      search.encFrom ||
      search.encTo ||
      search.dueMonth,
  );

  const fiscalSettings = {
    fiscalYearStart: store.settings.fiscalYearStart,
    fiscalYearEnd: store.settings.fiscalYearEnd,
  };

  useEffect(() => {
    if (viewMode !== "tableau") {
      setKpisCollapsed(false);
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setKpisCollapsed(el.scrollTop > 24);
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [viewMode, tableRows.length]);

  if (store.clientInvoices.length === 0) {
    return (
      <EmptyState
        title="Aucune facture client"
        description="Lancez une synchronisation Pennylane depuis Réglages."
        actionLabel="Réglages"
        actionTo="/finance/reglages"
      />
    );
  }

  const kpiItems = [
    {
      label: "Dehors",
      value: fmtEuro(kpis.dehors),
      hint:
        dso.dsoDays != null
          ? `hors à venir · DSO ${dso.dsoDays} j`
          : `${kpis.nbDehors} fact. · hors à venir`,
      to: "/finance/postes/clients" as const,
      search: searchBase({
        status: statusTab === "dehors" ? undefined : "dehors",
        invoice: undefined,
      }),
      active: statusTab === "dehors",
    },
    {
      label: "Relancer client",
      value: fmtEuro(kpis.aRelancerClient),
      tone: "bad" as const,
      hint: kpis.nbRelancerClient ? `${kpis.nbRelancerClient} fact.` : undefined,
      to: "/finance/postes/clients" as const,
      search: searchBase({
        status: statusTab === "chase" ? undefined : "chase",
        invoice: undefined,
      }),
      active: statusTab === "chase",
    },
    {
      label: "À déposer factor",
      value: fmtEuro(kpis.aDeposerFactor),
      tone: "warn" as const,
      hint: kpis.nbADeposerFactor
        ? `${kpis.nbADeposerFactor} fact. · dépôt non validé`
        : "Aucune en attente",
      to: "/finance/postes/clients" as const,
      search: searchBase({
        status: statusTab === "factor" ? undefined : "factor",
        invoice: undefined,
      }),
      active: statusTab === "factor" && kpis.nbADeposerFactor > 0,
    },
    {
      label: "Retenue factor",
      value: fmtEuro(kpis.retenueFactor),
      tone: "warn" as const,
      hint: kpis.nbRetenueFactor ? `${kpis.nbRetenueFactor} fact.` : undefined,
      to: "/finance/postes/clients" as const,
      search: searchBase({
        status: statusTab === "factor" ? undefined : "factor",
        invoice: undefined,
      }),
      active: statusTab === "factor",
    },
    {
      label: "À venir",
      value: fmtEuro(kpis.aVenir),
      to: "/finance/postes/clients" as const,
      search: searchBase({
        status: statusTab === "upcoming" ? undefined : "upcoming",
        invoice: undefined,
      }),
      active: statusTab === "upcoming",
    },
  ];

  return (
    <div className="flex flex-col gap-2 lg:h-full lg:min-h-0 lg:overflow-hidden">
      <div
        className={cn(
          "shrink-0 overflow-hidden transition-[max-height,opacity] duration-200 ease-out",
          kpisCollapsed ? "max-h-10 opacity-100" : "max-h-[28rem] opacity-100",
        )}
      >
        {kpisCollapsed ? (
          <button
            type="button"
            onClick={() => {
              setKpisCollapsed(false);
              scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="flex w-full items-center gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 text-left text-xs shadow-sm hover:bg-muted/40"
            title="Réafficher les indicateurs"
          >
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span>
                <span className="text-muted-foreground">Dehors </span>
                <span className="font-semibold">{fmtEuro(kpis.dehors)}</span>
              </span>
              <span className="text-error">
                <span className="opacity-80">Relancer </span>
                <span className="font-semibold">{fmtEuro(kpis.aRelancerClient)}</span>
              </span>
              {kpis.nbADeposerFactor ? (
                <span className="text-warning">
                  <span className="opacity-80">À déposer </span>
                  <span className="font-semibold">{fmtEuro(kpis.aDeposerFactor)}</span>
                </span>
              ) : null}
              <span className="text-warning">
                <span className="opacity-80">Factor </span>
                <span className="font-semibold">{fmtEuro(kpis.retenueFactor)}</span>
              </span>
              <span>
                <span className="text-muted-foreground">À venir </span>
                <span className="font-semibold">{fmtEuro(kpis.aVenir)}</span>
              </span>
            </span>
          </button>
        ) : (
          <div className="space-y-2">
            <KpiStrip items={kpiItems} />
            {collections.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {collections.slice(0, 4).map((w) => (
                  <div key={w.id} className="rounded-lg border border-border/60 px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                      {w.label}
                    </p>
                    <p className="text-sm font-semibold tabular-nums">{fmtEuro(w.amountTtc)}</p>
                    <p className="text-[11px] text-muted-foreground">{w.count} factures</p>
                  </div>
                ))}
              </div>
            ) : null}
            {(search.client ||
              search.chantier ||
              search.dueMonth ||
              search.dueFrom ||
              search.dueTo ||
              search.issuedFrom ||
              search.issuedTo ||
              search.encFrom ||
              search.encTo ||
              search.mode) && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs">
                <span className="font-medium">Filtre</span>
                {search.client ? <Badge variant="secondary">Client · {search.client}</Badge> : null}
                {search.chantier ? (
                  <Badge variant="secondary">Chantier · {search.chantier}</Badge>
                ) : null}
                {search.issuedFrom || search.issuedTo ? (
                  <Badge variant="secondary">
                    Émission · {fmtDateFr(search.issuedFrom) || "…"} →{" "}
                    {fmtDateFr(search.issuedTo) || "…"}
                  </Badge>
                ) : null}
                {search.dueMonth ? (
                  <Badge variant="secondary">Échéance · {search.dueMonth}</Badge>
                ) : null}
                {search.dueFrom || search.dueTo ? (
                  <Badge variant="secondary">
                    Échéance · {fmtDateFr(search.dueFrom) || "…"} → {fmtDateFr(search.dueTo) || "…"}
                  </Badge>
                ) : null}
                {search.encFrom || search.encTo ? (
                  <Badge variant="secondary">
                    Encaissement · {fmtDateFr(search.encFrom) || "…"} →{" "}
                    {fmtDateFr(search.encTo) || "…"}
                  </Badge>
                ) : null}
                {search.mode ? (
                  <Badge variant="secondary">
                    Mode · {search.mode === "factor" ? "Factor" : "Banque"}
                  </Badge>
                ) : null}
                <Link
                  to="/finance/postes/clients"
                  search={{}}
                  className="ml-auto inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                  Tout afficher
                </Link>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="z-20 shrink-0 space-y-2 rounded-xl border border-border/70 bg-card p-2.5 shadow-sm sm:p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">Recouvrement</h2>
            <PennylaneBadge />
          </div>
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
              placeholder="Client, n°, chantier…"
              className="h-8 pl-8 text-xs"
            />
          </div>
          <div className="inline-flex rounded-lg border border-border/70 bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode("liste");
                setTableSheetOpen(false);
                setKpisCollapsed(false);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                viewMode === "liste"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              aria-pressed={viewMode === "liste"}
              title="Vue détail"
            >
              <LayoutList className="h-3.5 w-3.5" />
              Détail
            </button>
            <button
              type="button"
              onClick={() => setViewMode("tableau")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                viewMode === "tableau"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              aria-pressed={viewMode === "tableau"}
              title="Vue tableau"
            >
              <Table2 className="h-3.5 w-3.5" />
              Tableau
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all" as const, label: "Toutes", count: counts.all },
              { id: "dehors" as const, label: "Dehors", count: counts.dehors },
              { id: "chase" as const, label: "Relancer", count: counts.chase },
              { id: "factor" as const, label: "Factor", count: counts.factor },
              { id: "upcoming" as const, label: "À venir", count: counts.upcoming },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                statusTab === tab.id
                  ? "bg-foreground text-background"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted",
              )}
            >
              {tab.label}
              <span
                className={cn(
                  "rounded-full px-1.5 text-[10px] tabular-nums",
                  statusTab === tab.id ? "bg-background/20" : "bg-background/70",
                )}
              >
                {tab.count}
              </span>
            </button>
          ))}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-border/70 bg-muted/40 p-0.5">
              {(
                [
                  { id: undefined, label: "Tous" },
                  { id: "banque" as const, label: "Banque" },
                  { id: "factor" as const, label: "Factor" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => patchSearch({ mode: opt.id })}
                  className={cn(
                    "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                    (search.mode ?? undefined) === opt.id
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <EmissionPeriodPicker
              from={search.issuedFrom}
              to={search.issuedTo}
              settings={fiscalSettings}
              onChange={(issuedFrom, issuedTo) => patchSearch({ issuedFrom, issuedTo })}
              onCustomRequest={focusIssuedCustomDates}
            />
            <button
              type="button"
              onClick={() => setDatesOpen((o) => !o)}
              className={cn(
                "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium",
                datesOpen || hasDateFilters
                  ? "border-primary/40 bg-primary/5 text-foreground"
                  : "border-border/70 text-muted-foreground hover:bg-muted",
              )}
            >
              Dates
              <ChevronDown
                className={cn("h-3 w-3 transition-transform", datesOpen && "rotate-180")}
              />
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                className="rounded border-border"
                checked={hideSoldees}
                onChange={(e) => patchSearch({ open: e.target.checked ? "1" : "0" })}
              />
              Hors soldées
            </label>
            {nbExclues > 0 ? (
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  className="rounded border-border"
                  checked={showExclues}
                  onChange={(e) => setShowExclues(e.target.checked)}
                />
                Exclues ({nbExclues})
              </label>
            ) : null}
          </div>
        </div>
        {datesOpen ? (
          <div className="space-y-2 border-t border-border/50 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-medium text-muted-foreground">Date d&apos;émission</p>
              <EmissionPeriodPicker
                from={search.issuedFrom}
                to={search.issuedTo}
                settings={fiscalSettings}
                onChange={(issuedFrom, issuedTo) => patchSearch({ issuedFrom, issuedTo })}
                onCustomRequest={() => issuedFromInputRef.current?.focus()}
                emptyLabel="Période d'émission"
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-[11px]">
                <span className="font-medium text-muted-foreground">Émission du</span>
                <Input
                  ref={issuedFromInputRef}
                  type="date"
                  className="h-8 text-xs"
                  value={search.issuedFrom ?? ""}
                  onChange={(e) =>
                    patchSearch({ issuedFrom: e.target.value || undefined })
                  }
                />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="font-medium text-muted-foreground">Émission au</span>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={search.issuedTo ?? ""}
                  onChange={(e) => patchSearch({ issuedTo: e.target.value || undefined })}
                />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="font-medium text-muted-foreground">Échéance du</span>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={search.dueFrom ?? ""}
                  onChange={(e) =>
                    patchSearch({ dueFrom: e.target.value || undefined, dueMonth: undefined })
                  }
                />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="font-medium text-muted-foreground">Échéance au</span>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={search.dueTo ?? ""}
                  onChange={(e) =>
                    patchSearch({ dueTo: e.target.value || undefined, dueMonth: undefined })
                  }
                />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="font-medium text-muted-foreground">Encaissement du</span>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={search.encFrom ?? ""}
                  onChange={(e) => patchSearch({ encFrom: e.target.value || undefined })}
                />
              </label>
              <label className="space-y-1 text-[11px]">
                <span className="font-medium text-muted-foreground">Encaissement au</span>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={search.encTo ?? ""}
                  onChange={(e) => patchSearch({ encTo: e.target.value || undefined })}
                />
              </label>
              {hasDateFilters ? (
                <button
                  type="button"
                  className="text-left text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline sm:col-span-2"
                  onClick={() =>
                    patchSearch({
                      dueFrom: undefined,
                      dueTo: undefined,
                      issuedFrom: undefined,
                      issuedTo: undefined,
                      encFrom: undefined,
                      encTo: undefined,
                      dueMonth: undefined,
                    })
                  }
                >
                  Effacer les dates
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {viewMode === "tableau" ? (
        <>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm">
            {tableRows.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                Aucune facture pour ce filtre.
              </p>
            ) : (
              <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 z-10 border-b border-border/70 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
                    <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      <th className="w-10 px-3 py-3">
                        <input
                          type="checkbox"
                          className="rounded border-border"
                          checked={allVisibleChecked}
                          ref={(el) => {
                            if (el) el.indeterminate = someVisibleChecked && !allVisibleChecked;
                          }}
                          onChange={toggleCheckAllVisible}
                          aria-label="Tout sélectionner"
                          title="Tout sélectionner"
                        />
                      </th>
                      <th className="whitespace-nowrap px-2 py-3 font-semibold">Client</th>
                      <th className="whitespace-nowrap px-3 py-3 font-semibold">Statut</th>
                      <th className="whitespace-nowrap px-3 py-3 font-semibold">Échéance</th>
                      <th className="whitespace-nowrap px-3 py-3 font-semibold">Encaissement</th>
                      <th className="whitespace-nowrap px-3 py-3 text-right font-semibold">
                        À encaisser
                      </th>
                      <th className="whitespace-nowrap px-4 py-3 text-right font-semibold">TTC</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((r) => {
                      const source = encaissementSource(r);
                      const active = selected?.id === r.id;
                      const checked = checkedSet.has(r.id);
                      return (
                        <tr
                          key={r.id}
                          onClick={() => {
                            selectInvoice(r.id);
                            setTableSheetOpen(true);
                          }}
                          className={cn(
                            "cursor-pointer border-b border-border/40 transition-colors",
                            checked
                              ? "bg-primary/8"
                              : active
                                ? "bg-primary/6"
                                : "hover:bg-muted/40",
                          )}
                        >
                          <td
                            className="w-10 px-3 py-3 align-middle"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              className="rounded border-border"
                              checked={checked}
                              onChange={() => toggleChecked(r.id)}
                              aria-label={`Sélectionner ${r.inv.number || r.inv.client || r.id}`}
                            />
                          </td>
                          <td className="max-w-[280px] px-2 py-3 align-middle">
                            <p className="truncate text-sm font-semibold leading-snug text-foreground">
                              {r.inv.client || "Client"}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                              {store.clientInvoiceOverrides?.[r.id]?.exclu
                                ? "Exclue · "
                                : ""}
                              {r.mode === "factor" ? "Factor" : "Banque"}
                              {r.inv.number ? ` · ${r.inv.number}` : ""}
                              {r.note ? ` · ${r.note}` : ""}
                            </p>
                          </td>
                          <td className="px-3 py-3 align-middle">
                            <StatusPill label={r.label} toneClass={r.toneClass} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 align-middle text-sm tabular-nums text-muted-foreground">
                            {fmtDateFr(r.echeance || r.inv.dueDate) || "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 align-middle">
                            <p
                              className={cn(
                                "text-sm font-medium tabular-nums",
                                r.expectedDate ? "text-foreground" : "text-foreground/90",
                              )}
                            >
                              {fmtDateFr(r.dateEnc) || "—"}
                            </p>
                            {source ? (
                              <p className="text-[11px] text-muted-foreground">{source}</p>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right align-middle">
                            <span
                              className={cn(
                                "text-base font-semibold tabular-nums",
                                r.statut === "en_retard_client" || r.statut === "a_relancer_factor"
                                  ? "text-error"
                                  : "text-foreground",
                              )}
                            >
                              {fmtEuro(r.aEncaisserNous)}
                            </span>
                            {r.dejaEncaisse > 0.5 ? (
                              <p className="text-[11px] tabular-nums text-muted-foreground">
                                déjà {fmtEuro(r.dejaEncaisse)}
                              </p>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right align-middle text-sm tabular-nums text-muted-foreground">
                            {fmtEuro(r.totalTtc)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="sticky bottom-0 border-t border-border/70 bg-muted/70 backdrop-blur">
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-3 text-sm font-medium text-muted-foreground"
                      >
                        {selectionTotals ? (
                          <>
                            Sélection · {selectionTotals.count} facture
                            {selectionTotals.count > 1 ? "s" : ""}
                            <button
                              type="button"
                              className="ml-2 text-[11px] underline-offset-2 hover:text-foreground hover:underline"
                              onClick={() => setCheckedIds([])}
                            >
                              Effacer
                            </button>
                          </>
                        ) : (
                          <>
                            {tableTotals.count} facture{tableTotals.count > 1 ? "s" : ""}
                            {tableTotals.encaisse > 0.5
                              ? ` · déjà encaissé ${fmtEuro(tableTotals.encaisse)}`
                              : ""}
                          </>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-base font-bold tabular-nums">
                        {fmtEuro(
                          selectionTotals ? selectionTotals.aEncaisser : tableTotals.aEncaisser,
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right text-sm tabular-nums text-muted-foreground">
                        {fmtEuro(selectionTotals ? selectionTotals.ttc : tableTotals.ttc)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          <Sheet open={tableSheetOpen} onOpenChange={setTableSheetOpen}>
            <SheetContent
              side="right"
              className="w-full overflow-y-auto p-0 sm:max-w-md"
            >
              {selected && selectedVue ? (
                <>
                  <SheetHeader className="border-b border-border/60 px-4 py-4 text-left">
                    <SheetTitle className="pr-8 text-base leading-snug">
                      {selected.client || "Facture"}
                    </SheetTitle>
                    <SheetDescription>
                      {selected.number || selected.id}
                      {selectedVue.mode === "factor" ? " · Factor" : " · Banque"}
                    </SheetDescription>
                  </SheetHeader>
                  <InvoiceDetailPanel
                    selected={selected}
                    selectedVue={selectedVue}
                    store={store}
                    pdfUrl={pdfUrl}
                    pdfLoading={pdfLoading}
                    pdfError={pdfError}
                    onClientMode={setClientModeEncaissement}
                    onPatchOverride={patchOverride}
                    compact
                  />
                </>
              ) : null}
            </SheetContent>
          </Sheet>
        </>
      ) : (
        <div className="grid min-h-0 flex-1 overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)_minmax(280px,320px)]">
          <section className="flex min-h-[320px] flex-col border-b border-border/70 lg:min-h-0 lg:border-b-0 lg:border-r">
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {list.length === 0 ? (
                <li className="p-4 text-xs text-muted-foreground">Aucune facture pour ce filtre.</li>
              ) : (
                list.map((v) => (
                  <li key={v.inv.id}>
                    <InvoiceListItem
                      active={selected?.id === v.inv.id}
                      date={v.echeance || v.inv.date}
                      title={v.inv.client || "Client"}
                      subtitle={`${v.mode === "factor" ? "Factor" : "Banque"} · ${v.inv.number || v.inv.chantierCode || ""}`}
                      amount={v.aEncaisserNous > 0 ? v.aEncaisserNous : v.totalTtc}
                      statusLabel={v.label}
                      statusTone={v.toneClass}
                      onClick={() => selectInvoice(v.inv.id)}
                    />
                  </li>
                ))
              )}
            </ul>
          </section>

          <section className="relative hidden min-h-0 flex-col overflow-hidden bg-muted/20 lg:flex">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-card/80 px-3 py-2">
              <p className="truncate text-xs font-medium text-muted-foreground">
                {selected?.filename || selected?.number || "Aperçu facture"}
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
              {!selected ? (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  Sélectionnez une facture
                </div>
              ) : pdfUrl ? (
                <iframe
                  title={`Facture ${selected.number || selected.id}`}
                  src={pdfUrl}
                  className="absolute inset-0 h-full w-full border-0 bg-white"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                  <FileText className="h-10 w-10 text-muted-foreground/50" />
                  <p className="text-sm font-medium">Aperçu PDF</p>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    {pdfError ||
                      (pdfLoading
                        ? "Chargement du PDF Pennylane…"
                        : "Le PDF n’est pas encore disponible. Relancez Sync Pennylane puis réessayez.")}
                  </p>
                </div>
              )}
            </div>
          </section>

          <aside className="flex min-h-0 flex-col overflow-y-auto border-t border-border/70 lg:border-l lg:border-t-0">
            {selected && selectedVue ? (
              <InvoiceDetailPanel
                selected={selected}
                selectedVue={selectedVue}
                store={store}
                pdfUrl={pdfUrl}
                pdfLoading={pdfLoading}
                pdfError={pdfError}
                onClientMode={setClientModeEncaissement}
                onPatchOverride={patchOverride}
              />
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
                Aucune facture sélectionnée
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function InvoiceDetailPanel({
  selected,
  selectedVue,
  store,
  pdfUrl,
  pdfLoading,
  pdfError,
  onClientMode,
  onPatchOverride,
  compact = false,
}: {
  selected: ClientInvoice;
  selectedVue: VueRecouvrement;
  store: DafStore;
  pdfUrl: string | null;
  pdfLoading: boolean;
  pdfError: string | null;
  onClientMode: (inv: ClientInvoice, mode: ModeEncaissement) => void;
  onPatchOverride: (
    invId: string,
    patch: Partial<ClientInvoiceOverride>,
    clearKeys?: (keyof ClientInvoiceOverride)[],
  ) => void;
  compact?: boolean;
}) {
  const reglagesTreso = getTresoEntite(
    invoiceSocieteCode(selected, "MESELEC") || "MESELEC",
  ).reglages;
  const virementsFactor = useMemo(
    () =>
      selectedVue.mode === "factor"
        ? candidatsVirementFactor(selected, store.bankTransactions ?? [], {
            reglages: reglagesTreso,
            today: isoToday(),
            limit: 4,
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.bankTransactions identity
    [selected, selectedVue.mode, store.bankTransactions, reglagesTreso],
  );
  const virementLie = useMemo(() => {
    const id = store.clientInvoiceOverrides?.[selected.id]?.avanceFactorBankTxId;
    if (!id) return null;
    const tx = (store.bankTransactions ?? []).find((t) => t.id === id);
    if (!tx) return null;
    return {
      txId: tx.id,
      date: tx.date.slice(0, 10),
      montant: tx.amount,
      libelle: tx.label || "",
    };
  }, [store.bankTransactions, store.clientInvoiceOverrides, selected.id]);

  return (
    <div className="space-y-5 p-4">
      <div>
        <MoneyText
          value={
            selectedVue.aEncaisserNous > 0 ? selectedVue.aEncaisserNous : selectedVue.totalTtc
          }
          size={compact ? "lg" : "xl"}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          {selectedVue.aEncaisserNous > 0 ? "à encaisser (nous)" : "total TTC — soldée"}
          {(selected.amountTva ?? 0) !== 0 ? ` · TVA ${fmtEuro(selected.amountTva ?? 0)}` : ""}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusPill label={selectedVue.label} toneClass={selectedVue.toneClass} />
          <Badge variant="outline" className="text-[10px]">
            {selectedVue.mode === "factor" ? "Factor" : "Banque"}
          </Badge>
        </div>
        {selectedVue.relancer ? (
          <p className="mt-2 text-xs font-medium text-foreground">
            Relancer :{" "}
            <span className="text-error">
              {selectedVue.relancer === "client" ? "le client" : "le factor"}
            </span>
            {selectedVue.joursRetardEcheance > 0
              ? ` · ${selectedVue.joursRetardEcheance} j après échéance`
              : null}
          </p>
        ) : null}
      </div>

      <div className="space-y-2 rounded-lg border border-border/60 bg-muted/30 p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Encaissement
        </p>
        <div className="flex gap-1">
          {(["banque", "factor"] as const).map((m) => {
            const active = selectedVue.mode === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => onClientMode(selected, m)}
                className={cn(
                  "flex-1 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors",
                  active
                    ? "bg-foreground text-background"
                    : "bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                {m === "banque" ? "Banque" : "Factor"}
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-muted-foreground">
          Appliqué à toutes les factures de ce client (réglages tréso · clients affacturés).
        </p>
        {selectedVue.mode === "factor" ? (
          <div className="space-y-2">
            {selectedVue.statut === "a_deposer_factor" ? (
              <div className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-2 text-xs">
                <p className="font-medium text-warning">Dépôt factor non validé</p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Facture factorisée : confirmez le dépôt chez le factor. L&apos;avance ~
                  {fmtEuro(selectedVue.avanceTheorique)} sera alors prévue à J+2 dans la tréso.
                </p>
                <Button
                  type="button"
                  size="sm"
                  className="mt-2 h-7 w-full text-xs"
                  onClick={() => {
                    const today = new Date();
                    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
                    onPatchOverride(selected.id, {
                      modeEncaissement: "factor",
                      depotFactorLe: iso,
                    });
                  }}
                >
                  Valider : déposée chez le factor
                </Button>
              </div>
            ) : selectedVue.depotFactorLe && !selectedVue.avanceFactorRecue ? (
              <div className="rounded-md border border-border/50 bg-background px-2.5 py-2 text-[11px]">
                <p className="font-medium">
                  Déposée le{" "}
                  {new Date(selectedVue.depotFactorLe + "T12:00:00").toLocaleDateString("fr-FR")}
                </p>
                {selectedVue.dateAvanceEstimee ? (
                  <p className="mt-0.5 text-muted-foreground">
                    Avance ~{fmtEuro(selectedVue.avanceTheorique)} prévue le{" "}
                    {new Date(selectedVue.dateAvanceEstimee + "T12:00:00").toLocaleDateString(
                      "fr-FR",
                    )}
                  </p>
                ) : null}
                <button
                  type="button"
                  className="mt-1 text-[10px] text-primary hover:underline"
                  onClick={() => onPatchOverride(selected.id, {}, ["depotFactorLe"])}
                >
                  Annuler le dépôt
                </button>
              </div>
            ) : null}
            <label className="flex items-start gap-2 rounded-md border border-border/50 bg-background px-2.5 py-2 text-xs">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={Boolean(store.clientInvoiceOverrides?.[selected.id]?.avanceFactorRecue)}
                onChange={(e) => {
                  if (e.target.checked) {
                    const today = new Date();
                    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
                    const auto = meilleurVirementFactor(selected, store.bankTransactions ?? [], {
                      reglages: reglagesTreso,
                      today: iso,
                    });
                    onPatchOverride(selected.id, {
                      avanceFactorRecue: true,
                      depotFactorLe:
                        store.clientInvoiceOverrides?.[selected.id]?.depotFactorLe ??
                        auto?.date ??
                        iso,
                      ...(auto
                        ? { avanceFactorBankTxId: auto.txId }
                        : {}),
                    });
                  } else
                    onPatchOverride(selected.id, {}, [
                      "avanceFactorRecue",
                      "avanceFactorBankTxId",
                    ]);
                }}
              />
              <span>
                <span className="font-medium">Avance factor reçue</span>
                <span className="mt-0.5 block text-[10px] text-muted-foreground">
                  Ne garder que la retenue ~{fmtEuro(selectedVue.retenueTheorique)} dans le dehors
                  (si Pennylane affiche encore le TTC entier). Coche : associe un virement banque
                  proche de l&apos;avance ~{fmtEuro(selectedVue.avanceTheorique)} si trouvé.
                </span>
              </span>
            </label>
            {virementLie ? (
              <div className="rounded-md border border-success/30 bg-success/5 px-2.5 py-2 text-[11px]">
                <p className="font-medium text-success">Virement factor associé</p>
                <p className="mt-0.5 tabular-nums text-muted-foreground">
                  {fmtDateFr(virementLie.date)} · {fmtEuro(virementLie.montant)}
                </p>
                <p className="truncate text-muted-foreground" title={virementLie.libelle}>
                  {virementLie.libelle}
                </p>
              </div>
            ) : virementsFactor.length ? (
              <div className="space-y-1.5 rounded-md border border-border/50 bg-background px-2.5 py-2">
                <p className="text-[11px] font-medium">Associer un virement banque</p>
                <p className="text-[10px] text-muted-foreground">
                  Crédits proches de l&apos;avance théorique — clique pour marquer reçue.
                </p>
                <ul className="space-y-1">
                  {virementsFactor.map((v) => (
                    <li key={v.txId}>
                      <button
                        type="button"
                        className="flex w-full flex-col rounded-md border border-border/40 px-2 py-1.5 text-left text-[11px] hover:bg-muted/60"
                        onClick={() =>
                          onPatchOverride(selected.id, {
                            avanceFactorRecue: true,
                            depotFactorLe: v.date,
                            avanceFactorBankTxId: v.txId,
                            modeEncaissement: "factor",
                          })
                        }
                      >
                        <span className="font-medium tabular-nums">
                          {fmtDateFr(v.date)} · {fmtEuro(v.montant)}
                        </span>
                        <span className="truncate text-muted-foreground" title={v.libelle}>
                          {v.libelle}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : selectedVue.mode === "factor" &&
              !store.clientInvoiceOverrides?.[selected.id]?.avanceFactorRecue ? (
              <p className="text-[10px] text-muted-foreground">
                Aucun crédit banque ≈ avance trouvé (libellé factor / client). Sync banque ou
                coche manuellement.
              </p>
            ) : null}
          </div>
        ) : null}
        <label className="flex items-start gap-2 rounded-md border border-border/50 bg-background px-2.5 py-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={Boolean(store.clientInvoiceOverrides?.[selected.id]?.exclu)}
            onChange={(e) => {
              if (e.target.checked) onPatchOverride(selected.id, { exclu: true });
              else onPatchOverride(selected.id, {}, ["exclu"]);
            }}
          />
          <span>
            <span className="font-medium">Exclure</span>
            <span className="mt-0.5 block text-[10px] text-muted-foreground">
              Hors liste / KPIs recouvrement et hors prévisionnel tréso (Pennylane inchangé).
            </span>
          </span>
        </label>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
          <dt className="text-muted-foreground">Total TTC</dt>
          <dd className="text-right tabular-nums">
            <MoneyText value={selectedVue.totalTtc} />
          </dd>
          <dt className="text-muted-foreground">Déjà encaissé</dt>
          <dd className="text-right tabular-nums">
            <MoneyText value={selectedVue.dejaEncaisse} />
          </dd>
          <dt className="text-muted-foreground">À encaisser</dt>
          <dd className="text-right tabular-nums font-semibold">
            <MoneyText value={selectedVue.aEncaisserNous} />
          </dd>
          {selectedVue.mode === "factor" ? (
            <>
              <dt className="text-muted-foreground">Retenue ~20 %</dt>
              <dd className="text-right tabular-nums">
                <MoneyText value={selectedVue.retenueTheorique} />
              </dd>
              <dt className="text-muted-foreground">Libération estimée</dt>
              <dd className="text-right">
                {fmtDateFr(selectedVue.dateLiberationEstimee) || "—"}
              </dd>
            </>
          ) : null}
        </dl>
      </div>

      <div className="grid gap-3">
        <MetaField label="Client" value={selected.client} />
        <MetaField label="N° facture" value={selected.number} />
        <div className="grid grid-cols-2 gap-3">
          <MetaField label="Émission" value={fmtDateFr(selected.date)} />
          <MetaField label="Échéance" value={fmtDateFr(selected.dueDate)} />
        </div>
        {selectedVue.aEncaisserNous > 0.5 ? (
          <div className="space-y-2 rounded-lg border border-border/60 bg-card p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Encaissement prévu (terrain)
            </p>
            <label className="block space-y-1 text-xs">
              <span className="text-muted-foreground">Date prévue</span>
              <Input
                type="date"
                value={
                  store.clientInvoiceOverrides?.[selected.id]?.expectedDate?.slice(0, 10) ?? ""
                }
                onChange={(e) => {
                  const expectedDate = e.target.value;
                  if (expectedDate) onPatchOverride(selected.id, { expectedDate });
                  else onPatchOverride(selected.id, {}, ["expectedDate"]);
                }}
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-muted-foreground">Note</span>
              <Input
                placeholder="ex. confirmé par tel"
                value={store.clientInvoiceOverrides?.[selected.id]?.note ?? ""}
                onChange={(e) => {
                  const note = e.target.value;
                  if (note) onPatchOverride(selected.id, { note });
                  else onPatchOverride(selected.id, {}, ["note"]);
                }}
              />
            </label>
            <p className="text-[10px] text-muted-foreground">
              Prioritaire dans « Trésorerie à 30 jours ».
            </p>
          </div>
        ) : null}
        {!compact ? (
          <>
            <MetaField label="HT" value={<MoneyText value={selected.amountHt ?? 0} />} />
            <MetaField label="N° chantier" value={selected.chantierCode} />
            <MetaField label="Produit" value={selected.product || selected.comment} />
          </>
        ) : null}
      </div>

      <div className={cn("flex flex-col gap-2 pt-1", compact ? "" : "lg:hidden")}>
        {pdfUrl ? (
          <Button asChild>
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
  );
}
