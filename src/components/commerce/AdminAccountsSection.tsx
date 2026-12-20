import { useMemo, useState } from "react";
import {
  KeyRound,
  Loader2,
  Mail,
  MoreVertical,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  Settings,
  RefreshCw,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { AppShell, Panel } from "@/components/commerce/AppShell";
import { CommerceModuleRolePicker } from "@/components/commerce/CommerceModuleRolePicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCommerceAuth } from "@/hooks/useCommerceAuth";
import {
  useAllowCommerceEmail,
  useCommerceAccounts,
  useCreateCommerceAccount,
  useDeleteCommerceAccount,
  useSendCommercePasswordReset,
  useSetCommerceModuleRoles,
  useUpdateCommerceAccountPassword,
  type CommerceAccount,
} from "@/hooks/useCommerceAccounts";
import { useCommerceSettings, useSocietes } from "@/hooks/useCommerceData";
import { commerceAccountDisplayName, validateCommercePassword } from "@/lib/commerceAccounts";
import {
  COMMERCE_ALL_MODULES,
  countActiveCommerceModules,
  defaultFullCommerceModuleRoles,
  moduleRolesFromAccountRpc,
  summarizeCommerceModules,
  type CommerceModule,
  type CommerceModuleRole,
} from "@/lib/commerceModuleRoles";
import { syncErpCache } from "@/lib/syncErpCache";
import { useQueryClient } from "@tanstack/react-query";

function initiales(texte: string) {
  const mots = texte.split(/[\s.@_-]+/).filter(Boolean);
  return ((mots[0]?.[0] ?? "") + (mots[1]?.[0] ?? "")).toUpperCase() || "?";
}

function derniereConnexion(value: string | null | undefined) {
  if (!value) return "jamais connecté";
  return `vu ${formatDistanceToNow(new Date(value), { addSuffix: true, locale: fr })}`;
}

export function AdminPage() {
  const { user, canManageAccounts, hasModule, hasEditorAccess } = useCommerceAuth();
  const { data: settings } = useCommerceSettings();
  const { data: societes = [] } = useSocietes();
  const {
    data: accounts = [],
    isLoading: loadingAccounts,
    refetch,
  } = useCommerceAccounts(canManageAccounts);
  const createAccount = useCreateCommerceAccount();
  const allowEmail = useAllowCommerceEmail();
  const updatePassword = useUpdateCommerceAccountPassword();
  const sendReset = useSendCommercePasswordReset();
  const deleteAccount = useDeleteCommerceAccount();
  const setModuleRoles = useSetCommerceModuleRoles();
  const qc = useQueryClient();

  const canEditAdmin = hasEditorAccess("admin");
  const showComptes = canManageAccounts;
  const showParametres = hasModule("admin");

  const [busySync, setBusySync] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<"full" | "allow">("full");
  const [createForm, setCreateForm] = useState({
    email: "",
    password: "",
    confirm: "",
    prenom: "",
    nom: "",
  });
  const [createRoles, setCreateRoles] = useState(defaultFullCommerceModuleRoles);

  const [modulesTarget, setModulesTarget] = useState<CommerceAccount | null>(null);
  const [editRoles, setEditRoles] = useState(defaultFullCommerceModuleRoles);

  const [passwordTarget, setPasswordTarget] = useState<CommerceAccount | null>(null);
  const [passwordValue, setPasswordValue] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<CommerceAccount | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) => {
      const name = commerceAccountDisplayName(a).toLowerCase();
      return a.email.toLowerCase().includes(q) || name.includes(q);
    });
  }, [accounts, search]);

  const defaultTab = showComptes ? "comptes" : "parametres";

  async function handleSync() {
    if (!canEditAdmin) {
      toast.error("Droits d'édition Administration requis");
      return;
    }
    setBusySync(true);
    setSyncMsg(null);
    try {
      await syncErpCache();
      await qc.invalidateQueries();
      setSyncMsg("Synchronisation ERP réussie (employés, clients, fournisseurs).");
    } catch (err) {
      setSyncMsg(`Sync impossible : ${(err as Error).message}`);
    } finally {
      setBusySync(false);
    }
  }

  function resetCreateForm() {
    setCreateForm({ email: "", password: "", confirm: "", prenom: "", nom: "" });
    setCreateMode("full");
    setCreateRoles(defaultFullCommerceModuleRoles());
  }

  async function handleCreate() {
    const email = createForm.email.trim().toLowerCase();
    if (!email) {
      toast.error("Email requis");
      return;
    }

    try {
      if (createMode === "allow") {
        await allowEmail.mutateAsync({ email, module_roles: createRoles });
        toast.success(`Accès autorisé pour ${email}`);
      } else {
        const pwdError = validateCommercePassword(createForm.password, createForm.confirm);
        if (pwdError) {
          toast.error(pwdError);
          return;
        }
        await createAccount.mutateAsync({
          email,
          password: createForm.password,
          ...(createForm.prenom.trim() ? { prenom: createForm.prenom.trim() } : {}),
          ...(createForm.nom.trim() ? { nom: createForm.nom.trim() } : {}),
          module_roles: createRoles,
        });
        toast.success(`Compte créé pour ${email}`);
      }
      setCreateOpen(false);
      resetCreateForm();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Création impossible");
    }
  }

  async function handleSaveModules() {
    if (!modulesTarget?.user_id) {
      toast.error("Ce compte n'a pas encore d'utilisateur Auth — créez le compte complet d'abord");
      return;
    }
    try {
      await setModuleRoles.mutateAsync({
        user_id: modulesTarget.user_id,
        module_roles: editRoles,
      });
      toast.success("Modules mis à jour");
      setModulesTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Mise à jour impossible");
    }
  }

  async function handleUpdatePassword() {
    if (!passwordTarget?.user_id) {
      toast.error("Ce compte n'a pas encore d'utilisateur Auth");
      return;
    }
    const pwdError = validateCommercePassword(passwordValue, passwordConfirm);
    if (pwdError) {
      toast.error(pwdError);
      return;
    }
    try {
      await updatePassword.mutateAsync({
        user_id: passwordTarget.user_id,
        password: passwordValue,
      });
      toast.success("Mot de passe mis à jour");
      setPasswordTarget(null);
      setPasswordValue("");
      setPasswordConfirm("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Mise à jour impossible");
    }
  }

  async function handleSendReset(account: CommerceAccount) {
    try {
      await sendReset.mutateAsync({
        email: account.email,
        redirect_to: `${window.location.origin}/login`,
      });
      toast.success(`Email de réinitialisation envoyé à ${account.email}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Envoi impossible");
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await deleteAccount.mutateAsync({
        email: deleteTarget.email,
        ...(deleteTarget.user_id ? { user_id: deleteTarget.user_id } : {}),
      });
      toast.success("Compte retiré");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Suppression impossible");
    }
  }

  const creating = createAccount.isPending || allowEmail.isPending;

  if (!showComptes && !showParametres) {
    return (
      <AppShell title="Administration">
        <Panel title="Accès refusé">
          <p className="text-sm text-muted-foreground">
            Vous n&apos;avez pas accès au module Administration.
          </p>
        </Panel>
      </AppShell>
    );
  }

  const actifs = accounts.filter((a) => a.has_auth_user).length;
  const enAttente = accounts.length - actifs;

  function openModules(account: CommerceAccount) {
    setModulesTarget(account);
    setEditRoles(moduleRolesFromAccountRpc(account.module_roles));
  }

  return (
    <AppShell title="Administration" titleIcon={Settings}>
      <Tabs defaultValue={defaultTab} className="mx-auto max-w-4xl space-y-4">
        <TabsList className="grid h-11 w-full grid-cols-2 sm:inline-grid sm:w-auto">
          {showComptes ? (
            <TabsTrigger value="comptes" className="gap-1.5 text-sm">
              <Users className="h-4 w-4" />
              Équipe
            </TabsTrigger>
          ) : null}
          {showParametres ? (
            <TabsTrigger value="parametres" className="gap-1.5 text-sm">
              <RefreshCw className="h-4 w-4" />
              Connexion ERP
            </TabsTrigger>
          ) : null}
        </TabsList>

        {showComptes ? (
          <TabsContent value="comptes" className="space-y-4">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold tracking-tight">Membres de l&apos;équipe</h2>
                <p className="text-sm text-muted-foreground">
                  {accounts.length} compte{accounts.length !== 1 ? "s" : ""}
                  {enAttente > 0
                    ? ` · ${enAttente} invitation${enAttente > 1 ? "s" : ""} en attente`
                    : ""}
                </p>
              </div>
              <Button
                className="h-10 shrink-0"
                onClick={() => {
                  resetCreateForm();
                  setCreateOpen(true);
                }}
              >
                <UserPlus className="h-4 w-4 sm:mr-1.5" />
                <span className="hidden sm:inline">Ajouter un membre</span>
                <span className="sm:hidden">Ajouter</span>
              </Button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-11 pl-9"
                placeholder="Rechercher un nom ou un email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {loadingAccounts ? (
              <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Chargement des comptes…
              </div>
            ) : filtered.length === 0 ? (
              <p className="rounded-xl border border-dashed py-10 text-center text-sm text-muted-foreground">
                Aucun compte ne correspond.
              </p>
            ) : (
              <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-sm">
                {filtered.map((account) => {
                  const isSelf = Boolean(
                    user?.id && account.user_id && account.user_id === user.id,
                  );
                  const roles = moduleRolesFromAccountRpc(account.module_roles);
                  const nom = commerceAccountDisplayName(account);
                  const aUnNom = Boolean(nom) && nom !== "—";
                  return (
                    <li key={account.email} className="flex items-center gap-2 px-3 py-3 sm:px-4">
                      <button
                        type="button"
                        disabled={!account.has_auth_user}
                        onClick={() => openModules(account)}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left disabled:cursor-default"
                        title={account.has_auth_user ? "Modifier les accès" : undefined}
                      >
                        <span
                          className={cn(
                            "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                            account.has_auth_user
                              ? "bg-primary/12 text-primary"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          {initiales(aUnNom ? nom : account.email)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="truncate font-semibold">
                              {aUnNom ? nom : account.email}
                            </span>
                            {isSelf ? (
                              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                                Vous
                              </span>
                            ) : null}
                            {!account.has_auth_user ? (
                              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                Invitation en attente
                              </span>
                            ) : null}
                          </span>
                          {aUnNom ? (
                            <span className="block truncate text-sm text-muted-foreground">
                              {account.email}
                            </span>
                          ) : null}
                          <span className="mt-1 line-clamp-1 block text-xs text-muted-foreground">
                            {summarizeCommerceModules(roles)} ·{" "}
                            {derniereConnexion(account.last_sign_in_at)}
                          </span>
                        </span>
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 shrink-0"
                            aria-label={`Actions pour ${account.email}`}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-64">
                          <DropdownMenuItem
                            disabled={!account.has_auth_user}
                            onClick={() => openModules(account)}
                          >
                            <Shield className="mr-2 h-4 w-4" />
                            Modifier les accès
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={!account.has_auth_user}
                            onClick={() => {
                              setPasswordTarget(account);
                              setPasswordValue("");
                              setPasswordConfirm("");
                            }}
                          >
                            <KeyRound className="mr-2 h-4 w-4" />
                            Choisir un mot de passe
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => void handleSendReset(account)}
                            disabled={sendReset.isPending}
                          >
                            <Mail className="mr-2 h-4 w-4" />
                            Envoyer un lien de réinitialisation
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            disabled={isSelf}
                            onClick={() => setDeleteTarget(account)}
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Retirer l&apos;accès
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="text-xs leading-relaxed text-muted-foreground">
              Touchez un membre pour choisir, module par module, s&apos;il n&apos;a{" "}
              <strong>aucun accès</strong>, peut <strong>consulter</strong> ou peut{" "}
              <strong>modifier</strong>.{" "}
              <button
                type="button"
                className="font-medium text-primary underline-offset-2 hover:underline"
                onClick={() => void refetch()}
              >
                Actualiser la liste
              </button>
            </p>
          </TabsContent>
        ) : null}

        {showParametres ? (
          <TabsContent value="parametres" className="space-y-4">
            <section className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-semibold">Synchronisation avec l&apos;ERP</h2>
                  <p className="text-sm text-muted-foreground">
                    Employés, clients et fournisseurs. Dernière mise à jour :{" "}
                    <span className="font-medium text-foreground">
                      {settings?.last_erp_sync_at
                        ? new Date(settings.last_erp_sync_at).toLocaleString("fr-FR")
                        : "jamais"}
                    </span>
                  </p>
                </div>
                <Button
                  className="h-10"
                  onClick={() => void handleSync()}
                  disabled={busySync || !canEditAdmin}
                >
                  {busySync ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-1.5 h-4 w-4" />
                  )}
                  {busySync ? "Synchronisation…" : "Synchroniser maintenant"}
                </Button>
              </div>
              {syncMsg ? (
                <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm">{syncMsg}</p>
              ) : null}
            </section>

            <Panel title="Configuration technique">
              <p className="text-xs text-[var(--commerce-muted)]">
                Variables requises : <code>VITE_ERP_BRIDGE_URL</code>,{" "}
                <code>VITE_ERP_BRIDGE_KEY</code> (secret <code>COMMERCE_BRIDGE_SECRET</code> côté
                ERP).
              </p>
            </Panel>

            <Panel title="Sociétés d'exploitation" bodyClassName="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Nom</TableHead>
                    <TableHead>Bridge URL</TableHead>
                    <TableHead>Actif</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {societes.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-semibold">{s.code}</TableCell>
                      <TableCell>{s.nom}</TableCell>
                      <TableCell className="max-w-xs truncate text-xs">
                        {s.erp_bridge_url ?? "Par défaut (env)"}
                      </TableCell>
                      <TableCell>{s.actif ? "Oui" : "Non"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="border-t px-4 py-2 text-xs text-[var(--commerce-muted)]">
                Ajoutez une société dans <code>societes_exploitation</code> pour le
                multi-exploitant.
              </p>
            </Panel>
          </TabsContent>
        ) : null}
      </Tabs>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) resetCreateForm();
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ajouter un membre</DialogTitle>
            <DialogDescription>
              Créez son accès et choisissez ce qu&apos;il peut consulter ou modifier.
            </DialogDescription>
          </DialogHeader>

          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={createMode === "full" ? "default" : "outline"}
              onClick={() => setCreateMode("full")}
            >
              Avec mot de passe
            </Button>
            <Button
              type="button"
              size="sm"
              variant={createMode === "allow" ? "default" : "outline"}
              onClick={() => setCreateMode("allow")}
            >
              Invitation (lien / Microsoft)
            </Button>
          </div>

          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="create-email">Email</Label>
              <Input
                id="create-email"
                type="email"
                autoComplete="off"
                value={createForm.email}
                onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>

            {createMode === "full" ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="create-prenom">Prénom</Label>
                    <Input
                      id="create-prenom"
                      value={createForm.prenom}
                      onChange={(e) => setCreateForm((f) => ({ ...f, prenom: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="create-nom">Nom</Label>
                    <Input
                      id="create-nom"
                      value={createForm.nom}
                      onChange={(e) => setCreateForm((f) => ({ ...f, nom: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="create-password">Mot de passe</Label>
                  <Input
                    id="create-password"
                    type="password"
                    autoComplete="new-password"
                    value={createForm.password}
                    onChange={(e) => setCreateForm((f) => ({ ...f, password: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="create-confirm">Confirmer</Label>
                  <Input
                    id="create-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={createForm.confirm}
                    onChange={(e) => setCreateForm((f) => ({ ...f, confirm: e.target.value }))}
                  />
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                La personne se connectera avec un lien reçu par email ou son compte Microsoft. Ses
                accès s&apos;appliqueront à sa première connexion.
              </p>
            )}

            <div className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <Label>Accès par module</Label>
                <span className="text-xs text-muted-foreground">
                  {countActiveCommerceModules(createRoles)} / {COMMERCE_ALL_MODULES.length}
                </span>
              </div>
              <CommerceModuleRolePicker
                modules={COMMERCE_ALL_MODULES}
                getRole={(m) => createRoles[m]}
                onRoleChange={(module: CommerceModule, role: CommerceModuleRole) => {
                  setCreateRoles((prev) => ({ ...prev, [module]: role }));
                }}
                disabled={creating}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              Annuler
            </Button>
            <Button onClick={() => void handleCreate()} disabled={creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {createMode === "allow" ? "Inviter" : "Créer le compte"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!modulesTarget}
        onOpenChange={(open) => {
          if (!open) setModulesTarget(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Modifier les accès</DialogTitle>
            <DialogDescription>
              {modulesTarget?.email} — « Lecteur » peut consulter, « Éditeur » peut aussi modifier.
            </DialogDescription>
          </DialogHeader>
          <CommerceModuleRolePicker
            modules={COMMERCE_ALL_MODULES}
            getRole={(m) => editRoles[m]}
            onRoleChange={(module, role) => {
              setEditRoles((prev) => ({ ...prev, [module]: role }));
            }}
            disabled={setModuleRoles.isPending}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setModulesTarget(null)}
              disabled={setModuleRoles.isPending}
            >
              Annuler
            </Button>
            <Button onClick={() => void handleSaveModules()} disabled={setModuleRoles.isPending}>
              {setModuleRoles.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!passwordTarget}
        onOpenChange={(open) => {
          if (!open) {
            setPasswordTarget(null);
            setPasswordValue("");
            setPasswordConfirm("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Choisir un mot de passe</DialogTitle>
            <DialogDescription>
              Nouveau mot de passe pour {passwordTarget?.email}. Minimum 8 caractères.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="pwd-new">Nouveau mot de passe</Label>
              <Input
                id="pwd-new"
                type="password"
                autoComplete="new-password"
                value={passwordValue}
                onChange={(e) => setPasswordValue(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pwd-confirm">Confirmer</Label>
              <Input
                id="pwd-confirm"
                type="password"
                autoComplete="new-password"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setPasswordTarget(null);
                setPasswordValue("");
                setPasswordConfirm("");
              }}
              disabled={updatePassword.isPending}
            >
              Annuler
            </Button>
            <Button onClick={() => void handleUpdatePassword()} disabled={updatePassword.isPending}>
              {updatePassword.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retirer l&apos;accès ?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.email} ne pourra plus se connecter
              {deleteTarget?.has_auth_user ? " et son compte sera supprimé" : ""}. Cette action est
              irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteAccount.isPending}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteAccount.isPending}
              onClick={(e) => {
                e.preventDefault();
                void handleDelete();
              }}
            >
              {deleteAccount.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Retirer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}
