import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { addDaysIso, diffDays, fmtJour, fmtJourCourt, fmtMois } from "@/finance/lib/treso/dates";
import type { TresoDay, TresoTension, TresoTimeline } from "@/finance/lib/treso/engine";
import {
  CATEGORY_BY_ID,
  FAMILLE_BY_ID,
  STATUT_LABEL,
  STATUT_OPACITY,
  type TresoFlux,
} from "@/finance/lib/treso/types";

export type ZoomPreset = "semaine" | "mois" | "trimestre";

export const ZOOM_PX: Record<ZoomPreset, number> = { semaine: 26, mois: 7, trimestre: 2.4 };
const MIN_PX = 1.6;
const MAX_PX = 44;

export function presetForPx(px: number): ZoomPreset {
  if (px >= 14) return "semaine";
  if (px >= 4) return "mois";
  return "trimestre";
}

type Cluster = {
  key: string;
  date: string;
  sens: "entree" | "sortie";
  flux: TresoFlux[];
  montant: number;
  color: string;
  opacity: number;
  draggable: boolean;
};

const euro0 = (n: number) =>
  n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export const euroK = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1_000_000)
    return `${(n / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} M€`;
  if (a >= 10_000) return `${Math.round(n / 1000).toLocaleString("fr-FR")} k€`;
  if (a >= 1000) return `${(n / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} k€`;
  return euro0(n);
};

function levelColor(v: number, seuil: number) {
  if (v < 0) return "var(--flot-red)";
  if (v < seuil) return "var(--flot-orange)";
  return "var(--flot-blue)";
}

function pathFrom(points: Array<[number, number]>): string {
  if (!points.length) return "";
  let d = `M${points[0]![0].toFixed(1)},${points[0]![1].toFixed(1)}`;
  for (let i = 1; i < points.length; i++)
    d += `L${points[i]![0].toFixed(1)},${points[i]![1].toFixed(1)}`;
  return d;
}

export function Flottaison({
  timeline,
  flux,
  ghosts,
  seuil,
  plafond,
  start,
  end,
  today,
  px,
  onPxChange,
  onMoveFlux,
  onSelectFlux,
  draggingIds,
  onDragStateChange,
  compact,
  recenterKey = 0,
  recenterDate,
}: {
  timeline: TresoTimeline;
  flux: TresoFlux[];
  ghosts: Array<{ id: string; label: string; color: string; days: TresoDay[] }>;
  seuil: number;
  plafond: number;
  start: string;
  end: string;
  today: string;
  px: number;
  onPxChange: (px: number) => void;
  /** delta en jours ; commit=false pendant le glisser (aperçu en direct). */
  onMoveFlux: (ids: string[], deltaDays: number, commit: boolean) => void;
  onSelectFlux: (flux: TresoFlux[]) => void;
  draggingIds: Set<string>;
  onDragStateChange: (dragging: boolean) => void;
  compact: boolean;
  /** Chaque nouvelle valeur ramène la frise sur aujourd'hui (boutons de zoom). */
  recenterKey?: number;
  /** Date visée par le recentrage (centrée) ; sinon aujourd'hui à 30 %. */
  recenterDate?: string | undefined;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<{ date: number; cx: number } | null>(null);
  const [hintDismissed, setHintDismissed] = useState(() => {
    try {
      return localStorage.getItem("treso-drag-hint-dismissed") === "1";
    } catch {
      return false;
    }
  });
  const dismissHint = () => {
    setHintDismissed(true);
    try {
      localStorage.setItem("treso-drag-hint-dismissed", "1");
    } catch {
      /* stockage indisponible : on masque quand même pour cette session */
    }
  };
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [openTension, setOpenTension] = useState<TresoTension | null>(null);
  const [drag, setDrag] = useState<{ cluster: Cluster; startX: number; dx: number } | null>(null);
  const yDomainRef = useRef<[number, number] | null>(null);
  const [scrollX, setScrollX] = useState(0);
  const [viewW, setViewW] = useState(800);

  const nDays = diffDays(end, start) + 1;
  const LANE = compact ? 70 : 92;
  const CHART = compact ? 220 : 300;
  const AXIS = 24;
  const PAD_X = 12;
  const height = LANE + CHART + AXIS + LANE;
  const chartTop = LANE;
  const chartBottom = LANE + CHART;
  const width = nDays * px + PAD_X * 2;
  const xOf = useCallback((iso: string) => PAD_X + (diffDays(iso, start) + 0.5) * px, [px, start]);
  const xOfIdx = (i: number) => PAD_X + (i + 0.5) * px;
  const todayIdx = Math.max(0, diffDays(today, start));

  /* ---- Échelle Y (figée pendant un glisser pour éviter que tout saute) ---- */
  const yDomain = useMemo<[number, number]>(() => {
    if (drag && yDomainRef.current) return yDomainRef.current;
    let lo = Math.min(0, seuil);
    let hi = Math.max(seuil, 1);
    for (const d of timeline.days.slice(timeline.debutIdx)) {
      lo = Math.min(lo, d.bas);
      hi = Math.max(hi, d.haut);
    }
    // Les scénarios fantômes ne dilatent pas l'échelle : ils sont coupés au bord du graphique.
    const span = hi - lo || 1;
    const dom: [number, number] = [lo - span * 0.06, hi + span * 0.08];
    yDomainRef.current = dom;
    return dom;
  }, [timeline, seuil, drag]);

  const yOf = useCallback(
    (v: number) => {
      const [lo, hi] = yDomain;
      return chartBottom - ((v - lo) / (hi - lo)) * (CHART - 8) - 4;
    },
    [yDomain, chartBottom, CHART],
  );

  /* ---- Courbe ---- */
  const curve = useMemo(() => {
    const d0 = Math.min(timeline.debutIdx, todayIdx);
    const pts = timeline.days
      .map((d, i) => [xOfIdx(i), yOf(d.solde)] as [number, number])
      .slice(d0);
    const real = pts.slice(0, todayIdx - d0 + 1);
    const prev = pts.slice(todayIdx - d0);
    const area =
      pathFrom(pts) +
      `L${pts.at(-1)?.[0].toFixed(1)},${chartBottom}L${pts[0]?.[0].toFixed(1)},${chartBottom}Z`;
    const bandTop = timeline.days
      .slice(todayIdx)
      .map((d, i) => [xOfIdx(i + todayIdx), yOf(d.haut)] as [number, number]);
    const bandBot = timeline.days
      .slice(todayIdx)
      .map((d, i) => [xOfIdx(i + todayIdx), yOf(d.bas)] as [number, number])
      .reverse();
    const band = bandTop.length ? pathFrom([...bandTop, ...bandBot]) + "Z" : "";
    // Dégradé horizontal : bleu / orange / rouge selon le niveau de chaque jour.
    const stops: Array<{ off: number; color: string }> = [];
    let last = "";
    timeline.days.forEach((d, i) => {
      const c = levelColor(d.solde, seuil);
      if (c !== last) {
        const off = Math.max(0, Math.min(1, (xOfIdx(i) - px / 2) / width));
        if (last) stops.push({ off, color: last });
        stops.push({ off, color: c });
        last = c;
      }
    });
    stops.push({ off: 1, color: last });
    return { real: pathFrom(real), prev: pathFrom(prev), area, band, stops };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline, yOf, px, width, todayIdx, seuil, chartBottom]);

  const ghostPaths = useMemo(
    () =>
      ghosts.map((g) => ({
        ...g,
        d: pathFrom(
          g.days
            .slice(todayIdx)
            .map((d, i) => [xOfIdx(i + todayIdx), yOf(d.solde)] as [number, number]),
        ),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ghosts, yOf, px, todayIdx],
  );

  /* ---- Pastilles ---- */
  const bucket = Math.max(1, Math.ceil(10 / px));
  const clusters = useMemo(() => {
    const map = new Map<string, Cluster>();
    for (const f of flux) {
      if (draggingIds.has(f.id)) continue;
      const off = diffDays(f.date, start);
      const b = Math.floor(off / bucket);
      const key = `${b}|${f.sens}|${bucket > 1 ? CATEGORY_BY_ID[f.categorie]?.famille : f.categorie}`;
      let c = map.get(key);
      if (!c) {
        c = {
          key,
          date: bucket > 1 ? addDaysIso(start, b * bucket + Math.floor(bucket / 2)) : f.date,
          sens: f.sens,
          flux: [],
          montant: 0,
          color: "",
          opacity: 1,
          draggable: true,
        };
        map.set(key, c);
      }
      c.flux.push(f);
      c.montant += f.montant;
      c.draggable = c.draggable && f.draggable;
    }
    const list = [...map.values()];
    for (const c of list) {
      const top = c.flux.reduce((m, f) => (f.montant > m.montant ? f : m), c.flux[0]!);
      const cat = CATEGORY_BY_ID[top.categorie];
      const homogene = c.flux.every((f) => f.categorie === top.categorie);
      c.color = (homogene ? cat?.color : cat && FAMILLE_BY_ID[cat.famille].color) ?? "#888";
      c.opacity = STATUT_OPACITY[top.statut];
    }
    return list;
  }, [flux, draggingIds, start, bucket]);

  const rMax = compact ? 15 : 19;
  const amountRef = useMemo(() => {
    const sorted = clusters.map((c) => c.montant).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length * 0.95)] ?? 1;
  }, [clusters]);
  const radius = useCallback(
    (m: number) => Math.max(2.6, Math.min(rMax, Math.sqrt(m / (amountRef || 1)) * rMax)),
    [amountRef, rMax],
  );

  const placed = useMemo(() => {
    const byCol = new Map<string, Cluster[]>();
    for (const c of clusters) {
      const k = `${c.date}|${c.sens}`;
      const arr = byCol.get(k) ?? [];
      arr.push(c);
      byCol.set(k, arr);
    }
    const out: Array<{ c: Cluster; x: number; y: number; r: number }> = [];
    const overflow: Array<{ x: number; y: number; n: number; sens: string }> = [];
    for (const arr of byCol.values()) {
      arr.sort((a, b) => b.montant - a.montant);
      let offset = 4;
      arr.forEach((c, i) => {
        const r = radius(c.montant);
        if (offset + 2 * r > LANE - 6 || i >= 4) {
          if (i === arr.length - 1 || offset + 2 * r > LANE - 6) {
            const remaining = arr.length - i;
            if (!overflow.some((o) => o.x === xOf(c.date) && o.sens === c.sens))
              overflow.push({
                x: xOf(c.date),
                y: c.sens === "entree" ? 10 : height - 6,
                n: remaining,
                sens: c.sens,
              });
          }
          return;
        }
        const y = c.sens === "entree" ? chartTop - offset - r : chartBottom + AXIS + offset + r;
        out.push({ c, x: xOf(c.date), y, r });
        offset += 2 * r + 2;
      });
    }
    return { out, overflow };
  }, [clusters, radius, xOf, LANE, chartTop, chartBottom, height]);

  /* ---- Graduations du solde (k€) ---- */
  const yTicks = useMemo(() => {
    const [lo, hi] = yDomain;
    const raw = (hi - lo) / 5;
    const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw) ?? raw;
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Math.round(v));
    return out;
  }, [yDomain]);

  /* ---- Solde de fin de mois écrit sur la courbe ---- */
  const finsDeMois = useMemo(() => {
    const out: Array<{ x: number; y: number; v: number; date: string }> = [];
    let lastX = -Infinity;
    timeline.days.forEach((d, i) => {
      if (i < timeline.debutIdx) return;
      const next = timeline.days[i + 1];
      const isEnd = !next || next.date.slice(0, 7) !== d.date.slice(0, 7);
      if (!isEnd || d.date === today) return;
      const x = xOfIdx(i);
      if (x - lastX < 56) return;
      lastX = x;
      out.push({ x, y: yOf(d.solde), v: d.solde, date: d.date });
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline, yOf, px, today]);

  /* ---- Repères de temps ---- */
  const ticks = useMemo(() => {
    const months: Array<{ x: number; label: string; iso: string }> = [];
    const weeks: Array<{ x: number; label: string }> = [];
    for (let i = 0; i < nDays; i++) {
      const iso = addDaysIso(start, i);
      if (iso.endsWith("-01")) months.push({ x: PAD_X + i * px, label: fmtMois(iso), iso });
      if (px >= 14 && new Date(`${iso}T12:00:00Z`).getUTCDay() === 1)
        weeks.push({ x: PAD_X + i * px, label: iso.slice(8, 10) });
    }
    return { months, weeks };
  }, [nDays, start, px]);

  /* ---- Aujourd'hui à 30 % : au chargement puis à chaque recentrage demandé ---- */
  const lastRecenter = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || lastRecenter.current === recenterKey) return;
    lastRecenter.current = recenterKey;
    anchorRef.current = null;
    const cible =
      recenterDate && recenterDate >= start && recenterDate <= end ? recenterDate : null;
    el.scrollLeft = Math.max(
      0,
      cible ? xOf(cible) - el.clientWidth * 0.5 : xOf(today) - el.clientWidth * 0.3,
    );
    setScrollX(el.scrollLeft);
    setViewW(el.clientWidth);
  }, [xOf, today, recenterKey, recenterDate, start, end]);

  /* ---- Zoom ancré sous le curseur ---- */
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const a = anchorRef.current;
    if (!el || !a) return;
    el.scrollLeft = PAD_X + a.date * px - a.cx;
    anchorRef.current = null;
  }, [px]);

  const zoomAt = useCallback(
    (factor: number, clientX: number) => {
      const el = scrollRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = clientX - rect.left;
      const next = Math.max(MIN_PX, Math.min(MAX_PX, px * factor));
      if (next === px) return;
      anchorRef.current = { date: (el.scrollLeft + cx - PAD_X) / px, cx };
      onPxChange(next);
    },
    [px, onPxChange],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Pincement trackpad = ctrlKey ; molette verticale seule = défilement de la page.
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX);
        return;
      }
      if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    let pinch: { d: number } | null = null;
    const dist = (t: TouchList) =>
      Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { d: dist(e.touches) };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinch) return;
      e.preventDefault();
      const d = dist(e.touches);
      const mid = (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2;
      if (Math.abs(d - pinch.d) > 6) {
        zoomAt(d / pinch.d, mid);
        pinch = { d };
      }
    };
    const onTouchEnd = () => {
      pinch = null;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
    };
  }, [zoomAt]);

  /* ---- Glisser-déposer d'une pastille ---- */
  const lastDelta = useRef(0);
  const startDrag = (e: React.PointerEvent, c: Cluster) => {
    e.stopPropagation();
    e.preventDefault();
    lastDelta.current = 0;
    setDrag({ cluster: c, startX: e.clientX, dx: 0 });
    const ids = c.flux.map((f) => f.id);
    let moved = false;
    const minDelta = -Math.min(...c.flux.map((f) => Math.max(0, diffDays(f.date, today))));
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - e.clientX;
      if (!moved && Math.abs(dx) < 4) return;
      if (!moved) {
        moved = true;
        onDragStateChange(true);
        if (c.draggable) onMoveFlux(ids, 0, false);
      }
      if (!c.draggable) return;
      const delta = Math.max(minDelta, Math.round(dx / px));
      setDrag({ cluster: c, startX: e.clientX, dx: delta * px });
      if (delta !== lastDelta.current) {
        lastDelta.current = delta;
        onMoveFlux(ids, delta, false);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setDrag(null);
      onDragStateChange(false);
      if (!moved) onSelectFlux(c.flux);
      else if (c.draggable) onMoveFlux(ids, lastDelta.current, true);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  /* ---- Survol ---- */
  const onHover = (e: React.PointerEvent) => {
    if (drag) return;
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const i = Math.floor((e.clientX - rect.left - PAD_X) / px);
    setHoverIdx(i >= 0 && i < nDays ? i : null);
  };
  const hover = hoverIdx != null ? timeline.days[hoverIdx] : null;
  const hoverFlux = useMemo(
    () =>
      hover ? flux.filter((f) => f.date === hover.date).sort((a, b) => b.montant - a.montant) : [],
    [hover, flux],
  );

  const tooltipLeft = hoverIdx != null ? xOfIdx(hoverIdx) : 0;
  const flipTooltip = tooltipLeft - scrollX > viewW * 0.6;
  const animate = !drag;

  return (
    <div className="relative">
      {!hintDismissed ? (
        <div className="mb-1.5 flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs text-primary">
          <span>
            Clic = ouvrir le détail (dates une par une). Glisser ≡ = décaler tout le groupe.
          </span>
          <button
            type="button"
            className="ml-auto shrink-0 rounded-full p-0.5 text-primary/70 hover:text-primary"
            onClick={dismissHint}
            aria-label="Masquer l'astuce"
          >
            ✕
          </button>
        </div>
      ) : null}
      <div
        ref={scrollRef}
        className="flot-scroll relative overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-lg border border-border/70 bg-card"
        style={{ touchAction: "pan-x" }}
        onPointerLeave={() => setHoverIdx(null)}
        onScroll={(e) => {
          setScrollX(e.currentTarget.scrollLeft);
          setViewW(e.currentTarget.clientWidth);
        }}
      >
        <svg
          width={width}
          height={height}
          className={cn("block select-none", hoverFlux.length && !drag ? "cursor-pointer" : "")}
          onPointerMove={onHover}
          onPointerDown={onHover}
          onClick={() => {
            if (drag || !hoverFlux.length) return;
            onSelectFlux(hoverFlux);
          }}
          role="img"
          aria-label="Frise de trésorerie : solde prévisionnel, entrées au-dessus, sorties en dessous. Cliquez un jour pour voir le détail."
        >
          <defs>
            <linearGradient
              id="flot-level"
              x1="0"
              x2={width}
              y1="0"
              y2="0"
              gradientUnits="userSpaceOnUse"
            >
              {curve.stops.map((s, i) => (
                <stop key={i} offset={s.off} stopColor={s.color} />
              ))}
            </linearGradient>
            <mask id="flot-fade">
              <rect x="0" y={chartTop} width={width} height={CHART} fill="url(#flot-depth-mask)" />
            </mask>
            <linearGradient id="flot-depth-mask" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="white" stopOpacity="0.55" />
              <stop offset="1" stopColor="white" stopOpacity="0.08" />
            </linearGradient>
            <clipPath id="flot-chart-clip">
              <rect x="0" y={chartTop} width={width} height={CHART} />
            </clipPath>
          </defs>

          {/* Voies entrées / sorties */}
          <rect x="0" y="0" width={width} height={LANE} fill="var(--flot-lane)" />
          <rect x="0" y={chartBottom + AXIS} width={width} height={LANE} fill="var(--flot-lane)" />
          <rect
            x="0"
            y={chartTop}
            width={xOf(today) - px / 2}
            height={CHART}
            fill="var(--flot-past)"
          />

          {/* Grille mensuelle */}
          {ticks.months.map((m) => (
            <g key={m.iso}>
              <line x1={m.x} x2={m.x} y1={0} y2={height} stroke="var(--flot-grid)" />
              <text
                x={m.x + 4}
                y={chartBottom + 16}
                className="fill-muted-foreground text-[10.5px] font-medium"
              >
                {m.label}
              </text>
            </g>
          ))}
          {ticks.weeks.map((w) => (
            <g key={w.x}>
              <line
                x1={w.x}
                x2={w.x}
                y1={chartTop}
                y2={chartBottom}
                stroke="var(--flot-grid)"
                strokeDasharray="2 4"
              />
              <text
                x={w.x + 2}
                y={chartBottom + 16}
                className="fill-muted-foreground/70 text-[9px] tabular-nums"
              >
                {w.label}
              </text>
            </g>
          ))}

          {/* Périodes de tension */}
          {timeline.tensions.map((t) => (
            <rect
              key={t.id}
              x={xOf(t.debut) - px / 2}
              width={Math.max(px, (diffDays(t.fin, t.debut) + 1) * px)}
              y={chartTop}
              height={CHART}
              fill={t.niveau === "zero" ? "var(--flot-red)" : "var(--flot-orange)"}
              opacity={0.07}
            />
          ))}

          {/* Graduations horizontales */}
          {yTicks.map((v) => (
            <line
              key={`g${v}`}
              x1={0}
              x2={width}
              y1={yOf(v)}
              y2={yOf(v)}
              stroke="var(--flot-grid)"
              strokeDasharray={v === 0 ? undefined : "2 3"}
            />
          ))}

          <g clipPath="url(#flot-chart-clip)">
            {/* Eau */}
            <path
              d={curve.area}
              fill="url(#flot-level)"
              mask="url(#flot-fade)"
              style={animate ? { transition: "d 380ms cubic-bezier(.2,.7,.2,1)" } : undefined}
            />
            {/* Bande d'incertitude */}
            <path d={curve.band} fill="var(--flot-blue)" opacity={0.1} />
            {/* Zéro & seuil */}
            <line
              x1={0}
              x2={width}
              y1={yOf(0)}
              y2={yOf(0)}
              stroke="var(--flot-red)"
              strokeWidth={1}
              opacity={0.55}
            />
            {seuil > 0 ? (
              <line
                x1={0}
                x2={width}
                y1={yOf(seuil)}
                y2={yOf(seuil)}
                stroke="var(--flot-orange)"
                strokeDasharray="5 4"
                strokeWidth={1}
                opacity={0.8}
              />
            ) : null}
            {/* Scénarios fantômes */}
            {ghostPaths.map((g) => (
              <path
                key={g.id}
                d={g.d}
                fill="none"
                stroke={g.color}
                strokeWidth={1.4}
                strokeDasharray="1 3"
                strokeLinecap="round"
                opacity={0.9}
                style={animate ? { transition: "d 380ms cubic-bezier(.2,.7,.2,1)" } : undefined}
              />
            ))}
            {/* Solde réalisé (plein) et prévisionnel (pointillé) */}
            <path
              d={curve.real + curve.prev}
              fill="none"
              stroke="var(--card)"
              strokeWidth={5.5}
              strokeLinejoin="round"
              opacity={0.9}
            />
            <path
              d={curve.real}
              fill="none"
              stroke="url(#flot-level)"
              strokeWidth={2.8}
              strokeLinejoin="round"
            />
            <path
              d={curve.prev}
              fill="none"
              stroke="url(#flot-level)"
              strokeWidth={2.8}
              strokeDasharray="6 4"
              strokeLinejoin="round"
              style={animate ? { transition: "d 380ms cubic-bezier(.2,.7,.2,1)" } : undefined}
            />
          </g>

          {/* Solde de fin de mois */}
          {finsDeMois.map((m) => (
            <g key={m.date} pointerEvents="none">
              <circle
                cx={m.x}
                cy={m.y}
                r={3}
                fill={levelColor(m.v, seuil)}
                stroke="var(--card)"
                strokeWidth={1.5}
              />
              <text
                x={m.x}
                y={m.y - 8}
                textAnchor="middle"
                className="text-[10.5px] font-bold tabular-nums"
                fill={levelColor(m.v, seuil)}
                stroke="var(--card)"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {euroK(m.v)}
              </text>
            </g>
          ))}

          {/* Axe du solde, collé à gauche pendant le défilement */}
          <g pointerEvents="none">
            <rect
              x={scrollX}
              y={chartTop}
              width={54}
              height={CHART}
              fill="var(--card)"
              opacity={0.85}
            />
            {yTicks.map((v) => (
              <text
                key={`t${v}`}
                x={scrollX + 48}
                y={yOf(v) + 3.5}
                textAnchor="end"
                className={cn(
                  "text-[10px] tabular-nums",
                  v === 0 ? "fill-[var(--flot-red)] font-semibold" : "fill-muted-foreground",
                )}
              >
                {v === 0 ? "0 €" : euroK(v)}
              </text>
            ))}
            {seuil > 0 ? (
              <text
                x={scrollX + 58}
                y={yOf(seuil) - 4}
                className="fill-[var(--flot-orange)] text-[10px] font-semibold"
                stroke="var(--card)"
                strokeWidth={3}
                paintOrder="stroke"
              >
                Seuil {euroK(seuil)}
              </text>
            ) : null}
          </g>

          {/* Aujourd'hui */}
          <line
            x1={xOf(today)}
            x2={xOf(today)}
            y1={4}
            y2={height - 4}
            stroke="var(--foreground)"
            strokeWidth={1.2}
            opacity={0.7}
          />
          <rect
            x={xOf(today) - 36}
            y={chartTop + 4}
            width={72}
            height={16}
            rx={8}
            fill="var(--foreground)"
          />
          <text
            x={xOf(today)}
            y={chartTop + 15.5}
            textAnchor="middle"
            className="fill-background text-[10px] font-semibold"
          >
            Aujourd'hui
          </text>

          {/* Marqueurs de tension */}
          {timeline.tensions.map((t) => {
            const x = xOf(t.dateCreux);
            const y = yOf(t.creux);
            const red = t.niveau === "zero";
            return (
              <g
                key={`m-${t.id}`}
                className="cursor-pointer"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setOpenTension((cur) => (cur?.id === t.id ? null : t));
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <circle
                  cx={x}
                  cy={y}
                  r={5}
                  fill={red ? "var(--flot-red)" : "var(--flot-orange)"}
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              </g>
            );
          })}

          {/* Pastilles */}
          {placed.out.map(({ c, x, y, r }) => {
            const hypothese = c.flux.every((f) => f.statut === "hypothese");
            const ajuste = c.flux.some((f) => f.ajuste);
            return (
              <g
                key={c.key}
                transform={`translate(${x},${y})`}
                className={cn("flot-pastille", c.draggable ? "cursor-grab" : "cursor-pointer")}
                style={{ touchAction: "none" }}
                onPointerDown={(e) => startDrag(e, c)}
                onClick={(e) => e.stopPropagation()}
              >
                <circle r={r + (compact ? 9 : 3)} fill="transparent" />
                <circle
                  r={r}
                  fill={c.color}
                  fillOpacity={hypothese ? 0.15 : c.opacity}
                  stroke={ajuste ? "var(--foreground)" : hypothese ? c.color : "var(--card)"}
                  strokeWidth={ajuste || hypothese ? 1.6 : 1.2}
                  strokeDasharray={hypothese ? "2.5 2" : undefined}
                />
                {c.draggable && c.flux.length === 1 && r >= 7 ? (
                  <g className="pointer-events-none opacity-60" aria-hidden="true">
                    <line
                      x1={-r * 0.4}
                      x2={r * 0.4}
                      y1={-1.8}
                      y2={-1.8}
                      stroke="white"
                      strokeWidth={1}
                    />
                    <line
                      x1={-r * 0.4}
                      x2={r * 0.4}
                      y1={1.8}
                      y2={1.8}
                      stroke="white"
                      strokeWidth={1}
                    />
                  </g>
                ) : null}
                {c.flux.length > 1 && r >= 8 ? (
                  <text
                    textAnchor="middle"
                    y={3.5}
                    className="pointer-events-none fill-white text-[9px] font-bold"
                    style={hypothese ? { fill: c.color } : undefined}
                  >
                    {c.flux.length}
                  </text>
                ) : null}
              </g>
            );
          })}
          {placed.overflow.map((o, i) => (
            <text
              key={i}
              x={o.x}
              y={o.y}
              textAnchor="middle"
              className="fill-muted-foreground text-[9px] font-semibold"
            >
              +{o.n}
            </text>
          ))}

          {/* Pastille en cours de glisser */}
          {drag ? (
            <g
              transform={`translate(${xOf(drag.cluster.date) + drag.dx},${drag.cluster.sens === "entree" ? chartTop - 4 - radius(drag.cluster.montant) : chartBottom + AXIS + 4 + radius(drag.cluster.montant)})`}
            >
              <line
                x1={0}
                x2={0}
                y1={0}
                y2={drag.cluster.sens === "entree" ? CHART : -CHART}
                stroke={drag.cluster.color}
                strokeDasharray="3 3"
              />
              <circle
                r={radius(drag.cluster.montant) + 2}
                fill={drag.cluster.color}
                stroke="var(--foreground)"
                strokeWidth={1.5}
              />
              <g
                transform={`translate(0, ${drag.cluster.sens === "entree" ? -radius(drag.cluster.montant) - 10 : radius(drag.cluster.montant) + 16})`}
              >
                <rect x={-56} y={-11} width={112} height={18} rx={4} fill="var(--foreground)" />
                <text
                  textAnchor="middle"
                  y={2}
                  className="fill-background text-[10px] font-semibold tabular-nums"
                >
                  {fmtJourCourt(addDaysIso(drag.cluster.date, Math.round(drag.dx / px)))} ·{" "}
                  {Math.round(drag.dx / px) >= 0 ? "+" : ""}
                  {Math.round(drag.dx / px)} j
                </text>
              </g>
            </g>
          ) : null}

          {/* Curseur de survol */}
          {hover && !drag ? (
            <g pointerEvents="none">
              <line
                x1={tooltipLeft}
                x2={tooltipLeft}
                y1={chartTop}
                y2={chartBottom}
                stroke="var(--foreground)"
                opacity={0.35}
              />
              <circle
                cx={tooltipLeft}
                cy={yOf(hover.solde)}
                r={4}
                fill={levelColor(hover.solde, seuil)}
                stroke="var(--card)"
                strokeWidth={2}
              />
            </g>
          ) : null}
        </svg>

        {/* Bulle */}
        {hover && !drag ? (
          <div
            className="pointer-events-none absolute z-10 w-60 rounded-lg border border-border bg-popover/95 p-2.5 text-xs shadow-lg backdrop-blur"
            style={{
              left: flipTooltip ? tooltipLeft - 248 : tooltipLeft + 12,
              top: chartTop + 8,
            }}
          >
            <p className="font-semibold">
              {fmtJour(hover.date)}
              <span className="ml-1 font-normal text-muted-foreground">
                {hover.realise ? "· réalisé" : "· prévisionnel"}
              </span>
            </p>
            <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 [&_dd]:tabular-nums">
              <dt className="text-muted-foreground">Solde</dt>
              <dd
                className={cn(
                  "text-right font-semibold",
                  hover.solde < 0 ? "text-error" : hover.solde < seuil ? "text-warning" : "",
                )}
              >
                {euro0(hover.solde)}
              </dd>
              {!hover.realise ? (
                <>
                  <dt className="text-muted-foreground">Fourchette</dt>
                  <dd className="text-right">
                    {euroK(hover.bas)} → {euroK(hover.haut)}
                  </dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">Encours affacturage</dt>
              <dd className="text-right">{euro0(hover.encours)}</dd>
              <dt className="text-muted-foreground">Marge sur la ligne</dt>
              <dd className={cn("text-right", plafond - hover.encours < 0 && "text-error")}>
                {euro0(plafond - hover.encours)}
              </dd>
            </dl>
            {hoverFlux.length ? (
              <ul className="mt-2 space-y-0.5 border-t border-border/60 pt-1.5">
                {hoverFlux.slice(0, 6).map((f) => (
                  <li key={f.id} className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        background: CATEGORY_BY_ID[f.categorie]?.color,
                        opacity: STATUT_OPACITY[f.statut],
                      }}
                    />
                    <span className="min-w-0 flex-1 truncate">{f.libelle}</span>
                    <span
                      className={cn(
                        "shrink-0 tabular-nums",
                        f.sens === "entree" ? "text-success" : "text-error",
                      )}
                    >
                      {f.sens === "entree" ? "+" : "−"}
                      {euroK(f.montant)}
                    </span>
                  </li>
                ))}
                {hoverFlux.length > 6 ? (
                  <li className="text-muted-foreground">+ {hoverFlux.length - 6} autres flux</li>
                ) : null}
              </ul>
            ) : (
              <p className="mt-2 border-t border-border/60 pt-1.5 text-muted-foreground">
                Aucun flux ce jour
              </p>
            )}
            {hoverFlux.length ? (
              <p className="mt-1.5 border-t border-border/60 pt-1.5 text-[11px] font-medium text-primary">
                Cliquez pour voir le détail
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Détail d'un point de tension */}
      {openTension ? (
        <TensionCard
          tension={openTension}
          onClose={() => setOpenTension(null)}
          onSelectFlux={onSelectFlux}
          className="absolute right-2 top-2 z-20 w-80 max-w-[calc(100%-1rem)]"
        />
      ) : null}
    </div>
  );
}

export function TensionCard({
  tension,
  onClose,
  onSelectFlux,
  factorisables,
  factorGains,
  onToggleFactor,
  jours,
  onSelectJour,
  className,
}: {
  /** Dates cliquables de la période de tension, avec leur solde. */
  jours?: Array<{ date: string; solde: number }> | undefined;
  onSelectJour?: ((date: string) => void) | undefined;
  tension: TresoTension;
  onClose?: () => void;
  onSelectFlux: (flux: TresoFlux[]) => void;
  /** Factures clients non factorisées utiles pour combler ce creux. */
  factorisables?: TresoFlux[] | undefined;
  /** Avance nette du factor par id de flux (sinon montant encaissé en banque). */
  factorGains?: Map<string, number> | undefined;
  onToggleFactor?: ((f: TresoFlux, affacture: boolean) => void) | undefined;
  className?: string;
}) {
  const red = tension.niveau === "zero";
  const candidates = (factorisables ?? []).slice(0, 6);
  const gainOf = (f: TresoFlux) => factorGains?.get(f.id) ?? f.montant;
  return (
    <div
      className={cn(
        "rounded-lg border bg-popover p-3 text-xs shadow-lg",
        red ? "border-error/40" : "border-warning/40",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p
          className={cn(
            "flex items-center gap-1.5 text-sm font-semibold",
            red ? "text-error" : "text-warning",
          )}
        >
          <AlertTriangle className="h-4 w-4" />
          Ça coince le {fmtJourCourt(tension.dateCreux)}
        </p>
        {onClose ? (
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label="Fermer"
          >
            ✕
          </button>
        ) : null}
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 tabular-nums">
        <div>
          <dt className="text-muted-foreground">Début</dt>
          <dd className="font-semibold">{fmtJourCourt(tension.debut)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Creux max</dt>
          <dd className={cn("font-semibold", tension.creux < 0 ? "text-error" : "text-warning")}>
            {euroK(tension.creux)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Durée</dt>
          <dd className="font-semibold">{tension.dureeJours} j</dd>
        </div>
      </dl>
      {jours?.length && onSelectJour ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {jours.map((j) => (
            <button
              key={j.date}
              type="button"
              onClick={() => onSelectJour(j.date)}
              className={cn(
                "rounded-md border px-1.5 py-0.5 tabular-nums transition-colors hover:bg-muted",
                j.date === tension.dateCreux ? "border-error/50" : "border-border",
              )}
            >
              {fmtJourCourt(j.date)}{" "}
              <span className={cn("font-semibold", j.solde < 0 && "text-error")}>
                {euroK(j.solde)}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {candidates.length && onToggleFactor ? (
        <>
          <p className="mt-2.5 font-medium text-muted-foreground">
            Factoriser en 1 clic
            <span className="ml-1 font-normal">
              ({euroK(candidates.reduce((s, f) => s + f.montant, 0))})
            </span>
          </p>
          <ul className="mt-1 space-y-1">
            {candidates.map((f) => (
              <li
                key={f.id}
                className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-muted/60"
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left"
                  onClick={() => onSelectFlux([f])}
                  title={f.libelle}
                >
                  <span className="block truncate font-medium">{f.tiers || f.libelle}</span>
                  <span className="text-[10.5px] text-muted-foreground">
                    client paierait le {fmtJourCourt(f.date)}
                  </span>
                </button>
                <span className="shrink-0 font-semibold tabular-nums text-success">
                  +{euroK(gainOf(f))}
                </span>
                <button
                  type="button"
                  className="shrink-0 rounded-md border border-[#7c3aed]/40 bg-[#7c3aed]/10 px-2 py-1 text-[11px] font-semibold text-[#7c3aed] hover:bg-[#7c3aed]/20"
                  onClick={() => onToggleFactor(f, true)}
                >
                  Factor
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {tension.causes.length ? (
        <>
          <p className="mt-2.5 font-medium text-muted-foreground">Les 3 flux qui pèsent le plus</p>
          <ul className="mt-1 space-y-1">
            {tension.causes.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted"
                  onClick={() => onSelectFlux([f])}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: CATEGORY_BY_ID[f.categorie]?.color }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{f.libelle}</span>
                    <span className="text-[10.5px] text-muted-foreground">
                      {fmtJourCourt(f.date)}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-error">
                    −{euroK(f.montant)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
