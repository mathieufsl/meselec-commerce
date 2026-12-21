import { useCallback, useEffect, useState } from "react";
import { Loader2, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/finance/components/daf/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDafAuth } from "@/finance/hooks/useDafAuth";
import { useDafPermissions } from "@/finance/hooks/useDafPermissions";
import {
  addAllowedEmail,
  inviteDafUser,
  listAllowedEmails,
  removeAllowedEmail,
  updateAllowedEmailAccess,
  type DafAllowedEmail,
} from "@/finance/lib/dafAccess";
import {
  DAF_MODULES,
  DAF_MODULE_LEVEL_LABEL,
  emptyModuleGrants,
  type DafModuleGrants,
  type DafModuleLevel,
} from "@/finance/lib/dafModules";
import { cn } from "@/lib/utils";

const LEVELS: DafModuleLevel[] = ["none", "reader", "editor"];

function ModuleMatrix({
  modules,
  disabled,
  onChange,
}: {
  modules: DafModuleGrants;
  disabled?: boolean;
  onChange: (next: DafModuleGrants) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border/70">
      <table className="w-full min-w-[28rem] text-left text-xs">
        <thead className="bg-muted/50 text-muted-foreground">
          <tr>
            <th className="px-2.5 py-2 font-medium">Module</th>
            {LEVELS.map((l) => (
              <th key={l} className="px-2 py-2 text-center font-medium">
                {DAF_MODULE_LEVEL_LABEL[l]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DAF_MODULES.map((m) => (
            <tr key={m.id} className="border-t border-border/60">
              <td className="px-2.5 py-1.5 font-medium text-foreground">{m.label}</td>
              {LEVELS.map((l) => (
                <td key={l} className="px-2 py-1.5 text-center">
                  <input
                    type="radio"
                    name={`mod-${m.id}`}
                    className="h-3.5 w-3.5 accent-primary"
                    checked={modules[m.id] === l}
                    disabled={disabled}
                    onChange={() => onChange({ ...modules, [m.id]: l })}
                    aria-label={`${m.label} : ${DAF_MODULE_LEVEL_LABEL[l]}`}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function levelBadge(level: DafModuleLevel) {
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[10px] font-medium",
        level === "editor" && "bg-success/15 text-success",
        level === "reader" && "bg-muted text-muted-foreground",
        level === "none" && "bg-transparent text-muted-foreground/70",
      )}
    >
      {DAF_MODULE_LEVEL_LABEL[level]}
    </span>
  );
}

export function AdminAccessPanel() {
  const { user } = useDafAuth();
  const { isAdmin, refresh: refreshGrants } = useDafPermissions();
  const [rows, setRows] = useState<DafAllowedEmail[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [draftAdmin, setDraftAdmin] = useState(false);
  const [draftModules, setDraftModules] = useState<DafModuleGrants>(() =>
    emptyModuleGrants("editor"),
  );
  const [editing, setEditing] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listAllowedEmails());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Impossible de charger les accès.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!isAdmin) {
    return (
      <Panel title="Accès">
        <p className="text-sm text-muted-foreground">
          Seuls les administrateurs peuvent gérer les comptes et les droits par module.
        </p>
      </Panel>
    );
  }

  async function onAddOnly() {
    setBusy(true);
    try {
      const added = await addAllowedEmail(email, {
        isAdmin: draftAdmin,
        modules: draftModules,
      });
      setEmail("");
      toast.success(`${added} ajouté à l'allowlist.`);
      await refresh();
      await refreshGrants();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ajout impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function onInvite() {
    setBusy(true);
    try {
      const result = await inviteDafUser(email, {
        isAdmin: draftAdmin,
        modules: draftModules,
      });
      setEmail("");
      toast.success(result.message);
      await refresh();
      await refreshGrants();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invitation impossible.";
      if (/Failed to send|not found|404|FunctionsFetchError|Function not found/i.test(msg)) {
        try {
          const added = await addAllowedEmail(email, {
            isAdmin: draftAdmin,
            modules: draftModules,
          });
          setEmail("");
          toast.message(
            `${added} ajouté à l'allowlist. Déployez la function « daf-invite » pour envoyer l'email d'invitation.`,
          );
          await refresh();
          return;
        } catch (inner) {
          toast.error(inner instanceof Error ? inner.message : msg);
          return;
        }
      }
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function onRemove(target: string) {
    const me = (user?.email ?? "").toLowerCase();
    if (me && target.toLowerCase() === me) {
      toast.error("Vous ne pouvez pas retirer votre propre accès.");
      return;
    }
    if (rows.length <= 1) {
      toast.error("Impossible de vider toute la liste d'accès.");
      return;
    }
    if (!window.confirm(`Retirer l'accès de ${target} ?`)) return;
    setBusy(true);
    try {
      await removeAllowedEmail(target);
      toast.success(`${target} retiré.`);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Suppression impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function onSaveRow(row: DafAllowedEmail) {
    setBusy(true);
    try {
      await updateAllowedEmailAccess(row.email, {
        isAdmin: row.isAdmin,
        modules: row.modules,
      });
      toast.success(`Droits de ${row.email} enregistrés.`);
      setEditing(null);
      await refresh();
      await refreshGrants();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  }

  function setRowAdmin(emailKey: string, isAdmin: boolean) {
    setRows((prev) => prev.map((r) => (r.email === emailKey ? { ...r, isAdmin } : r)));
  }

  return (
    <div className="space-y-4">
      <Panel title="Créer / autoriser un compte">
        <p className="mb-3 text-sm text-muted-foreground">
          Tout le monde voit les <strong>mêmes données</strong> (trésorerie, factures, chantiers…).
          Les droits <strong>lecteur / éditeur</strong> limitent seulement qui peut modifier chaque
          module.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 space-y-1 text-sm">
            <span className="text-muted-foreground">Email</span>
            <Input
              type="email"
              placeholder="prenom.nom@meselec.fr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy || !email.trim()}
              onClick={() => void onInvite()}
              className="gap-1.5"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              Inviter (email)
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy || !email.trim()}
              onClick={() => void onAddOnly()}
            >
              Autoriser seulement
            </Button>
          </div>
        </div>

        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-primary"
            checked={draftAdmin}
            disabled={busy}
            onChange={(e) => setDraftAdmin(e.target.checked)}
          />
          Administrateur (peut gérer les accès)
        </label>

        <div className="mt-3 space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Droits par module</p>
          <ModuleMatrix
            modules={draftModules}
            disabled={busy || draftAdmin}
            onChange={setDraftModules}
          />
          {draftAdmin ? (
            <p className="text-[11px] text-muted-foreground">
              Un admin a automatiquement tous les modules en éditeur.
            </p>
          ) : null}
        </div>
      </Panel>

      <Panel
        title="Comptes autorisés"
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || busy}
            onClick={() => void refresh()}
          >
            Actualiser
          </Button>
        }
      >
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Chargement…
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun email dans l&apos;allowlist.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((row) => {
              const isMe = Boolean(
                user?.email && row.email.toLowerCase() === user.email.toLowerCase(),
              );
              const open = editing === row.email;
              return (
                <div
                  key={row.email}
                  className="rounded-xl border border-border/70 bg-card p-3 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {row.email}
                        {isMe ? (
                          <span className="ml-2 text-xs text-muted-foreground">(vous)</span>
                        ) : null}
                        {row.isAdmin ? (
                          <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            Admin
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {row.createdAt
                          ? `Ajouté le ${new Date(row.createdAt).toLocaleDateString("fr-FR")}`
                          : "—"}
                      </p>
                      {!open ? (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {DAF_MODULES.map((m) => (
                            <span key={m.id} className="inline-flex items-center gap-1 text-[11px]">
                              <span className="text-muted-foreground">{m.label}</span>
                              {levelBadge(row.modules[m.id])}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => setEditing(open ? null : row.email)}
                      >
                        {open ? "Fermer" : "Droits"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                        disabled={busy || isMe}
                        aria-label={`Retirer ${row.email}`}
                        onClick={() => void onRemove(row.email)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  {open ? (
                    <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary"
                          checked={row.isAdmin}
                          disabled={busy || isMe}
                          onChange={(e) => setRowAdmin(row.email, e.target.checked)}
                        />
                        Administrateur
                      </label>
                      <ModuleMatrix
                        modules={row.modules}
                        disabled={busy || row.isAdmin}
                        onChange={(next) =>
                          setRows((prev) =>
                            prev.map((r) => (r.email === row.email ? { ...r, modules: next } : r)),
                          )
                        }
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            setEditing(null);
                            void refresh();
                          }}
                        >
                          Annuler
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() => void onSaveRow(row)}
                        >
                          Enregistrer
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
