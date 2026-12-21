import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AdminAccessPanel } from "@/finance/components/daf/AdminAccessPanel";
import { AppShell, Panel } from "@/finance/components/daf/AppShell";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { resetDafStore, setDafStore, useDafStore } from "@/finance/lib/dafStore";
import { useCompanySelection } from "@/finance/lib/companySelection";
import {
  clearPennylaneApiKey,
  getPennylaneApiKey,
  hasPennylaneApiKey,
  maskPennylaneApiKey,
  setPennylaneApiKey,
  usePennylaneApiKeys,
} from "@/finance/lib/pennylaneKeys";
import {
  addSociete,
  getSocieteById,
  getSocietes,
  normalizeSocieteCode,
  pennylaneKeyEnvForCode,
  removeSociete,
  restoreSociete,
  updateSociete,
  useSocietes,
  validateSocieteInput,
  type DafSociete,
} from "@/finance/lib/societes";
import { uid } from "@/finance/lib/format";
import {
  resolveSyncCodes,
  usePennylaneSyncWithProgress,
} from "@/finance/hooks/usePennylaneSyncWithProgress";
import {
  describeStoreForReset,
  downloadDafStoreJson,
  importDafStoreJson,
  removeWithUndo,
} from "@/finance/lib/dafDestructiveActions";
import { loadDafCloudSnapshots, saveDafCloudSnapshots } from "@/finance/lib/dafCloudSnapshots";
import type { ClientPaymentTerm } from "@/finance/lib/dafTypes";
import { toast } from "sonner";

export const Route = createFileRoute("/finance/reglages")({
  component: AdminPage,
});

function AdminPage() {
  const store = useDafStore();
  const importRef = useRef<HTMLInputElement>(null);
  const societes = useSocietes();
  usePennylaneApiKeys(); // re-render when keys change
  const { selectedSocieteIds, isConsolidated, selectionLabel, selectSingle } =
    useCompanySelection();
  const { busy, runSync, dialog } = usePennylaneSyncWithProgress();
  const [msg, setMsg] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirm, setResetConfirm] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [draftCode, setDraftCode] = useState("");
  const [draftNom, setDraftNom] = useState("");
  const [draftGroupe, setDraftGroupe] = useState("BTP");
  const [draftSiren, setDraftSiren] = useState("");
  const [draftApiKey, setDraftApiKey] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DafSociete | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [cloudBusy, setCloudBusy] = useState(false);
  const [keyTarget, setKeyTarget] = useState<DafSociete | null>(null);
  const [keyDraft, setKeyDraft] = useState("");

  const resetSummary = useMemo(() => describeStoreForReset(store), [store]);
  const canConfirmReset = resetConfirm.trim().toUpperCase() === "RESET";
  const canConfirmDelete =
    !!deleteTarget && deleteConfirm.trim().toUpperCase() === deleteTarget.code;
  const normalizedDraftCode = normalizeSocieteCode(draftCode);
  const draftSecret = normalizedDraftCode
    ? pennylaneKeyEnvForCode(normalizedDraftCode)
    : "PENNYLANE_…_API_KEY";
  const addError = useMemo(() => {
    if (!addOpen) return null;
    if (!draftCode.trim() && !draftNom.trim()) return null;
    return validateSocieteInput({
      code: draftCode,
      nom: draftNom || draftCode,
      groupe: draftGroupe,
      siren: draftSiren || null,
    });
  }, [addOpen, draftCode, draftNom, draftGroupe, draftSiren]);

  async function handleSync(all = false, mode: "light" | "full" = "light") {
    setMsg(null);
    const codes = all
      ? getSocietes()
          .filter((s) => s.actif)
          .map((s) => s.code)
      : resolveSyncCodes(selectedSocieteIds, false);
    const results = await runSync(codes, { mode });
    if (!results) {
      setMsg("Sync impossible. Les données locales restent actives.");
      return;
    }
    const summary = codes
      .map((code) => {
        const p = results[code];
        if (!p) return code;
        const fourn = mode === "full" ? `, ${p.supplierInvoices.length} fourn.` : "";
        return `${code} (${p.clientInvoices.length} clients${fourn}, ${p.bankTransactions.length} txs, banque ${Math.round(p.bankBalance)} €)`;
      })
      .join(" · ");
    setMsg(`${mode === "light" ? "Sync rapide" : "Sync complète"} OK : ${summary}.`);
  }

  function addTerm() {
    const row: ClientPaymentTerm = {
      id: uid(),
      clientName: "Nouveau client",
      paymentTermsLabel: "45 FDM",
      delayDays: 45,
      active: true,
    };
    setDafStore((s) => ({ ...s, clientTerms: [...s.clientTerms, row] }));
  }

  function handleExportJson() {
    downloadDafStoreJson();
    toast.success("Export JSON téléchargé (store + sociétés + clés)");
  }

  function handleImportJson(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = JSON.parse(String(reader.result ?? ""));
        const { code } = importDafStoreJson(raw);
        toast.success(`Import JSON OK (${code}).`);
        setMsg(`Importé depuis ${file.name}`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Import JSON impossible.");
      }
    };
    reader.readAsText(file);
  }

  function selectedCodes(): string[] {
    return selectedSocieteIds
      .map((id) => getSocieteById(id)?.code)
      .filter((code): code is string => Boolean(code));
  }

  async function handleSaveCloud() {
    setCloudBusy(true);
    try {
      const result = await saveDafCloudSnapshots(selectedCodes());
      toast.success(
        `${result.count} société${result.count > 1 ? "s" : ""} sauvegardée${result.count > 1 ? "s" : ""}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sauvegarde cloud impossible.");
    } finally {
      setCloudBusy(false);
    }
  }

  async function handleLoadCloud() {
    if (
      !window.confirm(
        "Restaurer la sauvegarde cloud remplacera les données locales de la sélection. Continuer ?",
      )
    ) {
      return;
    }
    setCloudBusy(true);
    try {
      const result = await loadDafCloudSnapshots(selectedCodes());
      if (!result.count) {
        toast.info("Aucune sauvegarde cloud pour cette sélection.");
      } else {
        toast.success(
          `${result.count} société${result.count > 1 ? "s" : ""} restaurée${result.count > 1 ? "s" : ""}.`,
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Restauration cloud impossible.");
    } finally {
      setCloudBusy(false);
    }
  }

  function handleConfirmReset() {
    if (!canConfirmReset) return;
    downloadDafStoreJson("rmsfin-before-reset");
    resetDafStore();
    setResetOpen(false);
    setResetConfirm("");
    toast.success("Données remises à zéro (sociétés conservées · backup JSON téléchargé)");
  }

  function openAddDialog() {
    setDraftCode("");
    setDraftNom("");
    setDraftGroupe("BTP");
    setDraftSiren("");
    setDraftApiKey("");
    setAddOpen(true);
  }

  function handleAddSociete() {
    const nom = draftNom.trim() || normalizedDraftCode;
    const error = validateSocieteInput({
      code: draftCode,
      nom,
      groupe: draftGroupe,
      siren: draftSiren || null,
    });
    if (error) {
      toast.error(error);
      return;
    }
    try {
      const created = addSociete({
        code: draftCode,
        nom,
        groupe: draftGroupe,
        siren: draftSiren || null,
      });
      if (draftApiKey.trim()) {
        setPennylaneApiKey(created.code, draftApiKey);
      }
      selectSingle(created.id);
      setAddOpen(false);
      if (draftApiKey.trim()) {
        toast.success(`${created.code} ajoutée avec clé Pennylane`);
      } else {
        toast.success(`${created.code} ajoutée`, {
          description: `Ajoutez la Company API token pour synchroniser (ou posez ${created.pennylaneKeyEnv} en secret Edge).`,
          duration: 10000,
        });
      }
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  function openKeyDialog(s: DafSociete) {
    setKeyTarget(s);
    setKeyDraft("");
  }

  function handleSaveKey() {
    if (!keyTarget) return;
    const trimmed = keyDraft.trim();
    if (!trimmed) {
      toast.error("Collez la Company API token Pennylane.");
      return;
    }
    setPennylaneApiKey(keyTarget.code, trimmed);
    setKeyTarget(null);
    setKeyDraft("");
    toast.success(`Clé enregistrée pour ${keyTarget.code}`);
  }

  function handleClearKey() {
    if (!keyTarget) return;
    clearPennylaneApiKey(keyTarget.code);
    setKeyTarget(null);
    setKeyDraft("");
    toast.success(`Clé locale effacée pour ${keyTarget.code}`);
  }

  function requestRemoveSociete(id: string) {
    if (selectedSocieteIds.includes(id) && selectedSocieteIds.length === 1) {
      toast.error("Sélectionnez une autre société avant de supprimer celle-ci.");
      return;
    }
    const target = getSocieteById(id);
    if (!target) {
      toast.error("Société introuvable.");
      return;
    }
    setDeleteConfirm("");
    setDeleteTarget(target);
  }

  function handleConfirmDeleteSociete() {
    if (!deleteTarget || !canConfirmDelete) return;
    try {
      const removed = removeSociete(deleteTarget.id);
      const savedKey = getPennylaneApiKey(removed.code);
      clearPennylaneApiKey(removed.code);
      setDeleteTarget(null);
      setDeleteConfirm("");
      toast(`${removed.code} supprimée`, {
        duration: 8000,
        action: {
          label: "Annuler",
          onClick: () => {
            restoreSociete(removed);
            if (savedKey) setPennylaneApiKey(removed.code, savedKey);
          },
        },
      });
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <AppShell title="Réglages">
      {dialog}
      <div className="space-y-4">
        <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-card p-3 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Synchronisation Pennylane</p>
            <p className="truncate text-xs text-muted-foreground">
              {selectionLabel}
              {isConsolidated ? " · lecture consolidée" : ""}
              {" · "}
              Sync rapide = banque + clients · Complète = + fournisseurs + P&amp;L
            </p>
            {store.lastFullSyncAt ? (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Dernière sync complète : {new Date(store.lastFullSyncAt).toLocaleString("fr-FR")}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-warning">
                Aucune sync complète récente — lancez-en une pour le P&amp;L / fournisseurs.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 sm:justify-end">
            <Button
              variant="outline"
              onClick={() => handleSync(false, "light")}
              disabled={busy || isConsolidated}
            >
              {busy ? "Sync…" : "Rapide (sélection)"}
            </Button>
            <Button variant="outline" onClick={() => handleSync(true, "light")} disabled={busy}>
              {busy ? "Sync…" : "Rapide (toutes)"}
            </Button>
            <Button onClick={() => handleSync(false, "full")} disabled={busy || isConsolidated}>
              {busy ? "Sync…" : "Complète (sélection)"}
            </Button>
            <Button onClick={() => handleSync(true, "full")} disabled={busy}>
              {busy ? "Sync…" : "Complète (toutes)"}
            </Button>
          </div>
        </div>

        <p className="rounded-md border border-warning/40 bg-warning-subtle px-3 py-2 text-xs text-foreground">
          Données manuelles = navigateur local (sociétés + clés Pennylane). Exportez régulièrement
          (JSON).
        </p>

        <Panel
          title="Sauvegarde du cockpit"
          actions={
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" size="sm" onClick={handleExportJson}>
                Exporter JSON
              </Button>
              <Button variant="outline" size="sm" onClick={() => importRef.current?.click()}>
                Importer JSON
              </Button>
              <input
                ref={importRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  handleImportJson(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
              <Button variant="outline" size="sm" onClick={handleLoadCloud} disabled={cloudBusy}>
                Restaurer cloud
              </Button>
              <Button size="sm" onClick={handleSaveCloud} disabled={cloudBusy}>
                {cloudBusy ? "En cours…" : "Sauvegarder cloud"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setResetOpen(true)}>
                Réinitialiser
              </Button>
            </div>
          }
        >
          <p className="text-xs text-muted-foreground">
            Conserve les hypothèses, budgets et réglages de la sélection active.
          </p>
        </Panel>

        {msg ? (
          <p className="rounded-md bg-muted px-3 py-2 text-sm text-foreground">{msg}</p>
        ) : null}

        <Tabs defaultValue="acces">
          <TabsList>
            <TabsTrigger value="acces">Accès</TabsTrigger>
            <TabsTrigger value="settings">Paramètres</TabsTrigger>
            <TabsTrigger value="delais">Délais clients</TabsTrigger>
            <TabsTrigger value="societes">Sociétés</TabsTrigger>
          </TabsList>

          <TabsContent value="acces" className="mt-4">
            <AdminAccessPanel />
          </TabsContent>

          <TabsContent value="settings" className="mt-4">
            <Panel title="Seuils & TVA">
              {isConsolidated ? (
                <p className="mb-3 text-sm text-warning">
                  Vue consolidée : sélectionnez une seule société pour modifier les paramètres.
                </p>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Seuil alerte trésorerie (€)</span>
                  <Input
                    type="number"
                    value={store.settings.alertTresoThreshold}
                    onChange={(e) =>
                      setDafStore((s) => ({
                        ...s,
                        settings: {
                          ...s.settings,
                          alertTresoThreshold: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Taux TVA</span>
                  <Input
                    type="number"
                    step="0.01"
                    value={store.settings.tvaStandardRate}
                    onChange={(e) =>
                      setDafStore((s) => ({
                        ...s,
                        settings: {
                          ...s.settings,
                          tvaStandardRate: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Crédit TVA reporté</span>
                  <Input
                    type="number"
                    value={store.settings.tvaCreditReported}
                    onChange={(e) =>
                      setDafStore((s) => ({
                        ...s,
                        settings: {
                          ...s.settings,
                          tvaCreditReported: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Jour échéance TVA</span>
                  <Input
                    type="number"
                    min={1}
                    max={28}
                    value={store.settings.tvaDueDay ?? 24}
                    onChange={(e) =>
                      setDafStore((s) => ({
                        ...s,
                        settings: {
                          ...s.settings,
                          tvaDueDay: Math.min(28, Math.max(1, Number(e.target.value) || 24)),
                        },
                      }))
                    }
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Début exercice</span>
                  <Input
                    type="month"
                    value={store.settings.fiscalYearStart || "2026-01"}
                    onChange={(e) =>
                      setDafStore((s) => ({
                        ...s,
                        settings: {
                          ...s.settings,
                          fiscalYearStart: e.target.value || "2026-01",
                        },
                      }))
                    }
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Fin exercice</span>
                  <Input
                    type="month"
                    value={store.settings.fiscalYearEnd || "2026-12"}
                    onChange={(e) =>
                      setDafStore((s) => ({
                        ...s,
                        settings: {
                          ...s.settings,
                          fiscalYearEnd: e.target.value || "2026-12",
                        },
                      }))
                    }
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-muted-foreground">Seuil alerte BFR (€)</span>
                  <Input
                    type="number"
                    value={store.settings.alertBfrThreshold ?? 0}
                    onChange={(e) =>
                      setDafStore((s) => ({
                        ...s,
                        settings: {
                          ...s.settings,
                          alertBfrThreshold: Number(e.target.value) || 0,
                        },
                      }))
                    }
                  />
                </label>
              </div>
              <p className="mt-4 text-xs text-muted-foreground">
                Dernière sync Pennylane :{" "}
                {store.lastSyncAt ? new Date(store.lastSyncAt).toLocaleString("fr-FR") : "jamais"}
                {store.bankRefreshedAt
                  ? ` · banque ${new Date(store.bankRefreshedAt).toLocaleString("fr-FR")}`
                  : ""}
                {" · "}
                Sauvegarde cloud automatique (debounce 2,5 s) après chaque modification.
              </p>
            </Panel>

            <Panel title="Éliminations inter-sociétés" className="mt-4">
              <p className="mb-3 text-xs text-muted-foreground">
                Les factures clients/fournisseurs dont le nom matche sont retirées de la vue
                consolidée.
              </p>
              <div className="space-y-3">
                {(store.intercoRelations ?? []).map((rel) => (
                  <div key={rel.id} className="rounded-lg border border-border/60 p-3">
                    <p className="text-sm font-medium">
                      {rel.fromCode} ↔ {rel.toCode}
                    </p>
                    <p className="text-xs text-muted-foreground">{rel.label}</p>
                    <label className="mt-2 block space-y-1 text-sm">
                      <span className="text-muted-foreground">Noms à matcher (virgules)</span>
                      <Input
                        value={rel.matchNames.join(", ")}
                        onChange={(e) =>
                          setDafStore((s) => ({
                            ...s,
                            intercoRelations: (s.intercoRelations ?? []).map((r) =>
                              r.id === rel.id
                                ? {
                                    ...r,
                                    matchNames: e.target.value
                                      .split(",")
                                      .map((x) => x.trim().toLowerCase())
                                      .filter(Boolean),
                                  }
                                : r,
                            ),
                          }))
                        }
                      />
                    </label>
                  </div>
                ))}
              </div>
            </Panel>
          </TabsContent>

          <TabsContent value="delais" className="mt-4">
            <Panel
              title="Conditions de paiement clients"
              actions={
                <Button size="sm" onClick={addTerm}>
                  Ajouter
                </Button>
              }
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Client</TableHead>
                    <TableHead>Libellé</TableHead>
                    <TableHead className="text-right">Jours</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {store.clientTerms.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell>
                        <Input
                          value={t.clientName}
                          onChange={(e) =>
                            setDafStore((s) => ({
                              ...s,
                              clientTerms: s.clientTerms.map((x) =>
                                x.id === t.id ? { ...x, clientName: e.target.value } : x,
                              ),
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          value={t.paymentTermsLabel}
                          onChange={(e) =>
                            setDafStore((s) => ({
                              ...s,
                              clientTerms: s.clientTerms.map((x) =>
                                x.id === t.id ? { ...x, paymentTermsLabel: e.target.value } : x,
                              ),
                            }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          className="text-right"
                          type="number"
                          value={t.delayDays}
                          onChange={(e) =>
                            setDafStore((s) => ({
                              ...s,
                              clientTerms: s.clientTerms.map((x) =>
                                x.id === t.id
                                  ? { ...x, delayDays: Number(e.target.value) || 0 }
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
                          onClick={() =>
                            removeWithUndo(
                              "Délai client",
                              (s) => s.clientTerms,
                              (s, next) => ({ ...s, clientTerms: next }),
                              (x) => x.id === t.id,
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
          </TabsContent>

          <TabsContent value="societes" className="mt-4">
            <Panel
              title="Sociétés d'exploitation"
              actions={
                <Button size="sm" onClick={openAddDialog}>
                  Ajouter une société
                </Button>
              }
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Nom</TableHead>
                    <TableHead>Groupe</TableHead>
                    <TableHead>SIREN</TableHead>
                    <TableHead>Clé Pennylane</TableHead>
                    <TableHead className="w-[1%] whitespace-nowrap">Actif</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {societes.map((s) => (
                    <TableRow key={s.id} className={s.actif ? undefined : "opacity-60"}>
                      <TableCell className="font-medium font-mono text-xs">{s.code}</TableCell>
                      <TableCell>
                        <Input
                          value={s.nom}
                          onChange={(e) => {
                            try {
                              updateSociete(s.id, { nom: e.target.value });
                            } catch (err) {
                              toast.error((err as Error).message);
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          value={s.groupe}
                          onChange={(e) => {
                            try {
                              updateSociete(s.id, { groupe: e.target.value });
                            } catch (err) {
                              toast.error((err as Error).message);
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          value={s.siren ?? ""}
                          placeholder="9 chiffres"
                          onChange={(e) => {
                            const value = e.target.value.replace(/\D/g, "").slice(0, 9);
                            try {
                              updateSociete(s.id, { siren: value || null });
                            } catch (err) {
                              toast.error((err as Error).message);
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex min-w-[11rem] flex-col gap-1">
                          <span
                            className={
                              hasPennylaneApiKey(s.code)
                                ? "font-mono text-xs text-foreground"
                                : "text-xs text-muted-foreground"
                            }
                          >
                            {hasPennylaneApiKey(s.code)
                              ? maskPennylaneApiKey(s.code)
                              : "Non configurée"}
                          </span>
                          <Button variant="outline" size="sm" onClick={() => openKeyDialog(s)}>
                            {hasPennylaneApiKey(s.code) ? "Modifier" : "Ajouter la clé"}
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            try {
                              updateSociete(s.id, { actif: !s.actif });
                            } catch (err) {
                              toast.error((err as Error).message);
                            }
                          }}
                        >
                          {s.actif ? "Oui" : "Non"}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => requestRemoveSociete(s.id)}
                        >
                          Suppr.
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="mt-3 text-xs text-muted-foreground">
                Collez ici la Company API token V2 read-only Pennylane (scopes banque, factures,
                balance). Elle est stockée dans ce navigateur et envoyée au bridge à chaque sync.
                Alternative : secret Edge{" "}
                <span className="font-mono">{"PENNYLANE_<CODE>_API_KEY"}</span> (+{" "}
                <span className="font-mono">DAF_BRIDGE_SECRET</span>). Le reset démo n’efface pas
                cette liste.
              </p>
            </Panel>
          </TabsContent>
        </Tabs>

        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Ajouter une société</DialogTitle>
              <DialogDescription>
                Le code sert à la sync Pennylane. Vous pouvez coller la Company API token tout de
                suite.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 py-1">
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">Code</span>
                <Input
                  value={draftCode}
                  autoFocus
                  placeholder="ex. MESNOUVELLE"
                  onChange={(e) => {
                    const next = normalizeSocieteCode(e.target.value);
                    setDraftCode(next);
                    if (!draftNom || draftNom === draftCode) setDraftNom(next);
                  }}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">Nom</span>
                <Input
                  value={draftNom}
                  placeholder="Nom affiché"
                  onChange={(e) => setDraftNom(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">Groupe</span>
                <Input value={draftGroupe} onChange={(e) => setDraftGroupe(e.target.value)} />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">SIREN (optionnel)</span>
                <Input
                  value={draftSiren}
                  placeholder="9 chiffres"
                  inputMode="numeric"
                  onChange={(e) => setDraftSiren(e.target.value.replace(/\D/g, "").slice(0, 9))}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">Clé Pennylane (Company API token)</span>
                <Input
                  type="password"
                  value={draftApiKey}
                  placeholder="Collez le token ici"
                  autoComplete="off"
                  onChange={(e) => setDraftApiKey(e.target.value)}
                />
                <span className="text-xs text-muted-foreground">
                  Stockée localement · fallback Edge{" "}
                  <span className="font-mono">{draftSecret}</span>
                </span>
              </label>
              {addError ? <p className="text-xs text-destructive">{addError}</p> : null}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAddOpen(false)}>
                Annuler
              </Button>
              <Button
                onClick={handleAddSociete}
                disabled={Boolean(addError) || !normalizedDraftCode}
              >
                Ajouter
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={!!keyTarget}
          onOpenChange={(open) => {
            if (!open) {
              setKeyTarget(null);
              setKeyDraft("");
            }
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Clé Pennylane · {keyTarget?.code}</DialogTitle>
              <DialogDescription>
                Company API token V2 read-only. Stockée dans ce navigateur uniquement.
                {keyTarget && hasPennylaneApiKey(keyTarget.code) ? (
                  <>
                    {" "}
                    Clé actuelle :{" "}
                    <span className="font-mono">{maskPennylaneApiKey(keyTarget.code)}</span>
                  </>
                ) : null}
              </DialogDescription>
            </DialogHeader>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">Nouveau token</span>
              <Input
                type="password"
                value={keyDraft}
                placeholder="Collez le token ici"
                autoComplete="off"
                autoFocus
                onChange={(e) => setKeyDraft(e.target.value)}
              />
            </label>
            <DialogFooter className="gap-2 sm:justify-between">
              {keyTarget && hasPennylaneApiKey(keyTarget.code) ? (
                <Button variant="outline" onClick={handleClearKey}>
                  Effacer
                </Button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setKeyTarget(null);
                    setKeyDraft("");
                  }}
                >
                  Annuler
                </Button>
                <Button onClick={handleSaveKey} disabled={!keyDraft.trim()}>
                  Enregistrer
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog
          open={!!deleteTarget}
          onOpenChange={(open) => {
            if (!open) {
              setDeleteTarget(null);
              setDeleteConfirm("");
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer {deleteTarget?.code} ?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-3 text-sm text-muted-foreground">
                  <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-foreground">
                    Action irréversible dans la liste des sociétés. {deleteTarget?.code} disparaîtra
                    du switcher et des syncs. Les données locales déjà synchronisées pour cette
                    société resteront dans le navigateur mais ne seront plus accessibles via
                    l’interface.
                  </p>
                  <p>
                    Société :{" "}
                    <span className="font-medium text-foreground">{deleteTarget?.nom}</span>
                    {deleteTarget?.siren ? (
                      <>
                        {" "}
                        · SIREN{" "}
                        <span className="font-mono text-foreground">{deleteTarget.siren}</span>
                      </>
                    ) : null}
                  </p>
                  <label className="block space-y-1 text-foreground">
                    <span className="text-xs font-medium">
                      Tapez <span className="font-mono">{deleteTarget?.code}</span> pour confirmer
                    </span>
                    <Input
                      value={deleteConfirm}
                      onChange={(e) => setDeleteConfirm(e.target.value)}
                      placeholder={deleteTarget?.code}
                      autoComplete="off"
                      autoFocus
                    />
                  </label>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annuler</AlertDialogCancel>
              <Button
                variant="destructive"
                disabled={!canConfirmDelete}
                onClick={handleConfirmDeleteSociete}
              >
                Supprimer définitivement
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={resetOpen}
          onOpenChange={(open) => {
            setResetOpen(open);
            if (!open) setResetConfirm("");
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Réinitialiser toutes les données ?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-3 text-sm text-muted-foreground">
                  <p>
                    Ceci effacera : {resetSummary}. L’action est irréversible dans ce navigateur.
                  </p>
                  <p>
                    Les sociétés d’exploitation sont conservées. Un export JSON sera téléchargé
                    avant.
                  </p>
                  <label className="block space-y-1 text-foreground">
                    <span className="text-xs font-medium">
                      Tapez <span className="font-mono">RESET</span> pour confirmer
                    </span>
                    <Input
                      value={resetConfirm}
                      onChange={(e) => setResetConfirm(e.target.value)}
                      placeholder="RESET"
                      autoComplete="off"
                    />
                  </label>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annuler</AlertDialogCancel>
              <Button
                variant="destructive"
                disabled={!canConfirmReset}
                onClick={handleConfirmReset}
              >
                Confirmer le reset
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AppShell>
  );
}
