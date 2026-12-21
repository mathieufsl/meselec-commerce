import { useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Compass,
  Loader2,
  Search,
  Settings2,
  ShieldCheck,
  UserPlus,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import {
  useAllowCommerceEmail,
  useCommerceAccounts,
  useSetCommerceModuleRoles,
} from "@/hooks/useCommerceAccounts";
import { useDafAuth } from "@/finance/hooks/useDafAuth";
import { useDafPermissions } from "@/finance/hooks/useDafPermissions";
import {
  addAllowedEmail,
  listAllowedEmails,
  removeAllowedEmail,
  updateAllowedEmailAccess,
} from "@/finance/lib/dafAccess";
import type { DafModuleId } from "@/finance/lib/dafModules";
import type { CommerceModuleRolesMap } from "@/lib/commerceModuleRoles";
import {
  ACCESS_LEVELS,
  ACCESS_LEVEL_LABEL,
  COMMERCE_SCOPE,
  COMMERCE_SUBMODULES,
  FINANCE_SUBMODULES,
  STRATEGIE_OWN_ACL,
  allLevels,
  commerceRolesWith,
  financeGrantsWith,
  levelToCommerceRole,
  mergeAccounts,
  uniformLevel,
  type AccessLevel,
  type PersonAccess,
} from "@/lib/unifiedAccess";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Administration — RMS" }] }),
  component: AdminPage,
});

const DAF_QUERY_KEY = ["unified-daf-access"];
const FINANCE_IDS = FINANCE_SUBMODULES.map((m) => m.id as DafModuleId);

/* ------------------------------------------------------------------ */
/* Sélecteur de niveau                                                 */
/* ------------------------------------------------------------------ */

const LEVEL_CLASS: Record<AccessLevel | "mixed", string> = {
  none: "border-transparent bg-muted/60 text-muted-foreground",
  reader: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  editor: "border-primary/30 bg-primary/15 text-primary",
  mixed: "border-dashed border-border bg-background text-muted-foreground",
};

function LevelSelect({
  value,
  onChange,
  disabled,
  reason,
  label,
  allowMixed,
}: {
  value: AccessLevel | null;
  onChange: (level: AccessLevel) => void;
  disabled?: boolean | undefined;
  reason?: string | undefined;
  label: string;
  allowMixed?: boolean | undefined;
}) {
  const select = (
    <select
      aria-label={label}
      value={value ?? "mixed"}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as AccessLevel)}
      className={cn(
        "h-7 w-[84px] cursor-pointer appearance-none rounded-md border px-2 text-center text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        LEVEL_CLASS[value ?? "mixed"],
      )}
    >
      {allowMixed && value == null ? <option value="mixed">Mixte</option> : null}
      {ACCESS_LEVELS.map((l) => (
        <option key={l} value={l}>
          {ACCESS_LEVEL_LABEL[l]}
        </option>
      ))}
    </select>
  );
  if (!disabled || !reason) return select;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{select}</span>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

type GroupId = "commerce" | "finance";

function AdminPage() {
  const qc = useQueryClient();
  const { canManageAccounts } = useCommerceAuth();
  const { hasAccess: dafAccess } = useDafAuth();
  const { isAdmin: dafAdmin } = useDafPermissions();

  const commerceQ = useCommerceAccounts(canManageAccounts);
  const financeQ = useQuery({
    queryKey: DAF_QUERY_KEY,
    enabled: dafAccess,
    queryFn: listAllowedEmails,
  });
  const setCommerceRoles = useSetCommerceModuleRoles();

  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Record<GroupId, boolean>>({
    commerce: true,
    finance: true,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const people = useMemo(
    () => mergeAccounts(commerceQ.data, financeQ.data),
    [commerceQ.data, financeQ.data],
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return people;
    return people.filter((p) => p.email.includes(q) || (p.name ?? "").toLowerCase().includes(q));
  }, [people, search]);

  const loading = commerceQ.isLoading || financeQ.isLoading;
  const canEditCommerce = canManageAccounts;
  const canEditFinance = dafAdmin;

  async function run(key: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Enregistrement impossible");
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ["commerce-accounts"] });
      void qc.invalidateQueries({ queryKey: DAF_QUERY_KEY });
      void qc.invalidateQueries({ queryKey: ["daf-my-grants"] });
    }
  }

  function commerceBlockReason(p: PersonAccess): string | undefined {
    if (!canEditCommerce) return "Réservé aux gestionnaires de comptes Commerce";
    if (!p.commerce) return "Pas dans les accès Commerce : utilisez « Ajouter »";
    if (!p.commerce.userId) return "La personne ne s'est encore jamais connectée";
    return undefined;
  }

  function saveCommerce(p: PersonAccess, patch: Record<string, AccessLevel>, what: string) {
    const userId = p.commerce?.userId;
    if (!userId) return;
    const roles = commerceRolesWith(p, patch) as CommerceModuleRolesMap;
    void run(
      `${p.email}:c`,
      () => setCommerceRoles.mutateAsync({ user_id: userId, module_roles: roles }),
      `${p.name ?? p.email} · ${what}`,
    );
  }

  function saveFinance(
    p: PersonAccess,
    patch: Partial<Record<DafModuleId, AccessLevel>>,
    what: string,
    isAdmin?: boolean,
  ) {
    const modules = financeGrantsWith(p, patch);
    const admin = isAdmin ?? p.finance?.isAdmin ?? false;
    const empty = FINANCE_IDS.every((id) => modules[id] === "none") && !admin;
    void run(
      `${p.email}:f`,
      async () => {
        if (!p.finance) {
          if (empty) return;
          await addAllowedEmail(p.email, { modules, isAdmin: admin });
        } else if (empty) {
          await removeAllowedEmail(p.email);
        } else {
          await updateAllowedEmailAccess(p.email, { modules, isAdmin: admin });
        }
      },
      `${p.name ?? p.email} · ${what}`,
    );
  }

  const commerceCols = expanded.commerce ? COMMERCE_SUBMODULES : [];
  const financeCols = expanded.finance ? FINANCE_SUBMODULES : [];

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex min-h-dvh flex-col bg-background lg:h-dvh lg:overflow-hidden">
        <header className="flex shrink-0 flex-wrap items-center gap-3 border-b bg-card px-4 py-3 sm:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Accueil
          </Link>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <h1 className="text-lg font-semibold tracking-tight">Administration des accès</h1>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Nom ou email…"
                className="h-9 w-56 pl-8"
              />
            </div>
            {canEditCommerce || canEditFinance ? (
              <Button size="sm" onClick={() => setAdding(true)}>
                <UserPlus className="h-4 w-4" /> Ajouter
              </Button>
            ) : null}
          </div>
        </header>

        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-xs text-muted-foreground sm:px-8">
          <span>
            {people.length} personne(s) · le changement est enregistré dès qu'un niveau est choisi.
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Settings2 className="h-3.5 w-3.5" /> Réglages avancés :
            {canEditCommerce ? (
              <Link to="/commerce/admin" className="text-primary hover:underline">
                Commerce (mots de passe, profils)
              </Link>
            ) : null}
            {dafAccess ? (
              <Link to="/finance/reglages" className="text-primary hover:underline">
                Finance (sociétés, Pennylane)
              </Link>
            ) : null}
          </span>
        </div>

        <main className="min-h-0 flex-1 overflow-auto px-4 pb-6 sm:px-8">
          {loading ? (
            <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Chargement des accès…
            </div>
          ) : (
            <div className="w-max min-w-full rounded-xl border bg-card shadow-sm">
              <table className="w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-card">
                  <tr className="border-b">
                    <th
                      rowSpan={2}
                      className="sticky left-0 bg-card shadow-[inset_-1px_0_0_var(--border)] z-20 min-w-[220px] rounded-tl-xl px-4 py-2 text-left align-bottom font-medium"
                    >
                      Personne
                    </th>
                    <GroupHeader
                      icon={Briefcase}
                      label="Commerce"
                      span={1 + commerceCols.length}
                      expanded={expanded.commerce}
                      onToggle={() => setExpanded((e) => ({ ...e, commerce: !e.commerce }))}
                    />
                    <GroupHeader
                      icon={Wallet}
                      label="Finance"
                      span={2 + financeCols.length}
                      expanded={expanded.finance}
                      onToggle={() => setExpanded((e) => ({ ...e, finance: !e.finance }))}
                    />
                    <GroupHeader icon={Compass} label="Stratégie" span={1} />
                  </tr>
                  <tr className="border-b text-xs text-muted-foreground">
                    <SubHeader strong first>
                      Tout le module
                    </SubHeader>
                    {commerceCols.map((m) => (
                      <SubHeader key={m.id}>{m.label}</SubHeader>
                    ))}
                    <SubHeader strong first>
                      Tout le module
                    </SubHeader>
                    {financeCols.map((m) => (
                      <SubHeader key={m.id}>{m.label}</SubHeader>
                    ))}
                    <SubHeader>Admin Finance</SubHeader>
                    <SubHeader strong first>
                      Plan 2026-2032
                    </SubHeader>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((p) => {
                    const cReason = commerceBlockReason(p);
                    const cDisabled = Boolean(cReason) || busy === `${p.email}:c`;
                    const fReason = canEditFinance
                      ? undefined
                      : "Réservé aux administrateurs Finance";
                    const fDisabled = Boolean(fReason) || busy === `${p.email}:f`;
                    const cLevels = COMMERCE_SCOPE.map((m) => p.commerce?.levels[m] ?? "none");
                    const fLevels = FINANCE_IDS.map((id) => p.finance?.levels[id] ?? "none");
                    return (
                      <tr
                        key={p.email}
                        className="group border-b last:border-b-0 hover:bg-muted/30"
                      >
                        <td className="sticky left-0 bg-card shadow-[inset_-1px_0_0_var(--border)] z-[5] max-w-[260px] px-4 py-2 group-hover:bg-[color-mix(in_oklab,var(--muted)_30%,var(--card))]">
                          <div className="font-medium">{p.name ?? p.email}</div>
                          {p.name ? (
                            <div className="text-xs text-muted-foreground">{p.email}</div>
                          ) : null}
                        </td>

                        <Cell first>
                          <LevelSelect
                            label={`Commerce, tout le module, ${p.email}`}
                            value={uniformLevel(cLevels)}
                            allowMixed
                            disabled={cDisabled}
                            reason={cReason}
                            onChange={(l) =>
                              saveCommerce(
                                p,
                                allLevels(COMMERCE_SCOPE, l),
                                `Commerce : ${ACCESS_LEVEL_LABEL[l]}`,
                              )
                            }
                          />
                        </Cell>
                        {commerceCols.map((m) => (
                          <Cell key={m.id}>
                            <LevelSelect
                              label={`${m.label}, ${p.email}`}
                              value={
                                p.commerce?.levels[m.id as keyof typeof p.commerce.levels] ?? "none"
                              }
                              disabled={cDisabled}
                              reason={cReason}
                              onChange={(l) =>
                                saveCommerce(
                                  p,
                                  { [m.id]: l },
                                  `${m.label} : ${ACCESS_LEVEL_LABEL[l]}`,
                                )
                              }
                            />
                          </Cell>
                        ))}

                        <Cell first>
                          <LevelSelect
                            label={`Finance, tout le module, ${p.email}`}
                            value={uniformLevel(fLevels)}
                            allowMixed
                            disabled={fDisabled}
                            reason={fReason}
                            onChange={(l) =>
                              saveFinance(
                                p,
                                allLevels(FINANCE_IDS, l),
                                `Finance : ${ACCESS_LEVEL_LABEL[l]}`,
                              )
                            }
                          />
                        </Cell>
                        {financeCols.map((m) => (
                          <Cell key={m.id}>
                            <LevelSelect
                              label={`${m.label}, ${p.email}`}
                              value={p.finance?.levels[m.id as DafModuleId] ?? "none"}
                              disabled={fDisabled}
                              reason={fReason}
                              onChange={(l) =>
                                saveFinance(
                                  p,
                                  { [m.id as DafModuleId]: l },
                                  `${m.label} : ${ACCESS_LEVEL_LABEL[l]}`,
                                )
                              }
                            />
                          </Cell>
                        ))}
                        <Cell>
                          <input
                            type="checkbox"
                            aria-label={`Administrateur Finance, ${p.email}`}
                            checked={p.finance?.isAdmin ?? false}
                            disabled={fDisabled}
                            onChange={(e) =>
                              saveFinance(
                                p,
                                {},
                                e.target.checked ? "admin Finance" : "n'est plus admin Finance",
                                e.target.checked,
                              )
                            }
                            className="h-4 w-4 cursor-pointer accent-[color:var(--color-primary)] disabled:cursor-not-allowed"
                          />
                        </Cell>

                        <Cell first>
                          {STRATEGIE_OWN_ACL ? (
                            <LevelSelect
                              label={`Stratégie, ${p.email}`}
                              value={p.strategie}
                              disabled={cDisabled}
                              reason={cReason}
                              onChange={(l) =>
                                saveCommerce(
                                  p,
                                  { strategie: l },
                                  `Stratégie : ${ACCESS_LEVEL_LABEL[l]}`,
                                )
                              }
                            />
                          ) : (
                            <LevelSelect
                              label={`Stratégie, ${p.email}`}
                              value={p.strategie}
                              disabled
                              reason="Suit pour l'instant « Administration » de Commerce (droit propre à activer)"
                              onChange={() => undefined}
                            />
                          )}
                        </Cell>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 ? (
                    <tr>
                      <td
                        colSpan={99}
                        className="px-4 py-8 text-center text-sm text-muted-foreground"
                      >
                        Personne ne correspond.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>

      <AddPersonDialog
        open={adding}
        onOpenChange={setAdding}
        canCommerce={canEditCommerce}
        canFinance={canEditFinance}
        onDone={() => {
          void qc.invalidateQueries({ queryKey: ["commerce-accounts"] });
          void qc.invalidateQueries({ queryKey: DAF_QUERY_KEY });
        }}
      />
    </TooltipProvider>
  );
}

function GroupHeader({
  icon: Icon,
  label,
  span,
  expanded,
  onToggle,
}: {
  icon: LucideIcon;
  label: string;
  span: number;
  expanded?: boolean;
  onToggle?: () => void;
}) {
  return (
    <th colSpan={span} className="border-l px-3 py-2 text-left font-medium">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-primary" />
        {label}
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            className="ml-auto inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-normal text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {expanded ? (
              <>
                <ChevronLeft className="h-3.5 w-3.5" /> Réduire
              </>
            ) : (
              <>
                Sous-modules <ChevronRight className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        ) : null}
      </div>
    </th>
  );
}

function SubHeader({
  children,
  strong,
  first,
}: {
  children: React.ReactNode;
  strong?: boolean;
  first?: boolean;
}) {
  return (
    <th
      className={cn(
        "whitespace-nowrap px-2 py-1.5 text-center font-normal",
        strong && "font-medium text-foreground",
        first && "border-l",
      )}
    >
      {children}
    </th>
  );
}

function Cell({ children, first }: { children: React.ReactNode; first?: boolean }) {
  return <td className={cn("px-2 py-2 text-center", first && "border-l")}>{children}</td>;
}

/* ------------------------------------------------------------------ */
/* Ajout d'une personne                                                */
/* ------------------------------------------------------------------ */

function AddPersonDialog({
  open,
  onOpenChange,
  canCommerce,
  canFinance,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canCommerce: boolean;
  canFinance: boolean;
  onDone: () => void;
}) {
  const allow = useAllowCommerceEmail();
  const [email, setEmail] = useState("");
  const [commerce, setCommerce] = useState<AccessLevel>("reader");
  const [finance, setFinance] = useState<AccessLevel>("none");
  const [strategie, setStrategie] = useState<AccessLevel>("none");
  const [saving, setSaving] = useState(false);

  async function submit() {
    const target = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      toast.error("Adresse email invalide.");
      return;
    }
    setSaving(true);
    try {
      if (canCommerce && (commerce !== "none" || strategie !== "none")) {
        await allow.mutateAsync({
          email: target,
          module_roles: {
            ...Object.fromEntries(COMMERCE_SCOPE.map((m) => [m, levelToCommerceRole(commerce)])),
            strategie: levelToCommerceRole(strategie),
          } as CommerceModuleRolesMap,
        });
      }
      if (canFinance && finance !== "none") {
        await addAllowedEmail(target, { modules: allLevels(FINANCE_IDS, finance) });
      }
      toast.success(`${target} ajouté. Affinez ses sous-modules dans le tableau.`);
      setEmail("");
      onDone();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ajout impossible");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ajouter une personne</DialogTitle>
          <DialogDescription>
            Elle se connecte ensuite avec son email (Microsoft, lien magique ou mot de passe).
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="add-email">Email</Label>
            <Input
              id="add-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="prenom.nom@meselec.fr"
              autoFocus
            />
          </div>
          {canCommerce ? (
            <LevelRow icon={Briefcase} label="Commerce" value={commerce} onChange={setCommerce} />
          ) : null}
          {canFinance ? (
            <LevelRow icon={Wallet} label="Finance" value={finance} onChange={setFinance} />
          ) : null}
          {canCommerce ? (
            <LevelRow icon={Compass} label="Stratégie" value={strategie} onChange={setStrategie} />
          ) : null}
          <p className="text-xs text-muted-foreground">
            Le niveau choisi s'applique à tous les sous-modules ; affinez ensuite dans le tableau.
            Si la personne n'a encore jamais ouvert de session, ses sous-modules Commerce se règlent
            après sa première connexion.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button onClick={() => void submit()} disabled={saving || !email.trim()}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Ajouter
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LevelRow({
  icon: Icon,
  label,
  value,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  value: AccessLevel;
  onChange: (l: AccessLevel) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="inline-flex items-center gap-2 text-sm font-medium">
        <Icon className="h-4 w-4 text-primary" /> {label}
      </span>
      <LevelSelect label={label} value={value} onChange={onChange} />
    </div>
  );
}
