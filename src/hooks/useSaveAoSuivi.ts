import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AO_VISITE_LABELS, type AoVisiteStatut, type AppelOffre } from "@/lib/commerceTypes";

/** Champs de suivi modifiables depuis le tableau et la fiche mobile. */
export type AoSuiviField =
  | "date_limite_depot"
  | "heure_limite_depot"
  | "chiffreur"
  | "lots_pour_nous"
  | "visite_statut"
  | "visite_note"
  | "certifs_exigees"
  | "certifs_alerte";

export type AoSuiviPatch = Partial<Pick<AppelOffre, AoSuiviField>>;

const FIELD_LABELS: Record<AoSuiviField, string> = {
  date_limite_depot: "Date limite",
  heure_limite_depot: "Heure limite",
  chiffreur: "Chiffreur",
  lots_pour_nous: "Lot(s) pour nous",
  visite_statut: "Visite",
  visite_note: "Note de visite",
  certifs_exigees: "Certifs / qualifs",
  certifs_alerte: "Alerte certif",
};

function display(field: AoSuiviField, v: unknown): string {
  if (v == null || v === "") return "(vide)";
  if (field === "visite_statut") return AO_VISITE_LABELS[v as AoVisiteStatut] ?? String(v);
  if (field === "certifs_alerte") return v ? "oui" : "non";
  const s = String(v);
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
}

/**
 * Enregistre des champs de suivi d'un AO sans écraser une modification faite
 * entre-temps par quelqu'un d'autre : l'écriture n'a lieu que si chaque champ
 * vaut encore ce que l'utilisateur avait sous les yeux. Sinon rien n'est écrit,
 * et un message propose de garder la valeur en base ou de la remplacer.
 */
export function useSaveAoSuivi() {
  const qc = useQueryClient();

  async function write(id: string, patch: AoSuiviPatch, expected: AoSuiviPatch | null) {
    let q = supabase.from("appels_offres").update(patch).eq("id", id);
    if (expected) {
      for (const [k, v] of Object.entries(expected)) {
        q = v == null ? q.is(k, null) : q.eq(k, v as string | boolean);
      }
    }
    const { data, error } = await q.select("id");
    if (error) throw error;
    return (data ?? []).length > 0;
  }

  return async function save(ao: AppelOffre, patch: AoSuiviPatch): Promise<void> {
    const fields = Object.keys(patch) as AoSuiviField[];
    const expected: AoSuiviPatch = {};
    for (const f of fields) {
      (expected as Record<string, unknown>)[f] = ao[f] ?? null;
    }
    try {
      const ok = await write(ao.id, patch, expected);
      if (ok) {
        void qc.invalidateQueries();
        return;
      }
      // Conflit : lire la valeur actuelle pour la montrer.
      const { data: current, error } = await supabase
        .from("appels_offres")
        .select(fields.join(","))
        .eq("id", ao.id)
        .maybeSingle();
      if (error) throw error;
      void qc.invalidateQueries();
      if (!current) {
        toast.error("Cet AO n'existe plus, modification non enregistrée.");
        return;
      }
      const row = current as unknown as Record<string, unknown>;
      const changed = fields.filter((f) => (row[f] ?? null) !== (ao[f] ?? null));
      const lines = (changed.length ? changed : fields).map(
        (f) =>
          `${FIELD_LABELS[f]} : « ${display(f, row[f])} » en base, ta saisie « ${display(f, patch[f])} »`,
      );
      toast.warning("Modifié entre-temps par quelqu'un d'autre", {
        description: `${lines.join("\n")}. Rien n'a été écrasé.`,
        duration: 30_000,
        action: {
          label: "Remplacer par ma saisie",
          onClick: () => {
            void write(ao.id, patch, null)
              .then(() => {
                void qc.invalidateQueries();
                toast.success("Ta saisie a remplacé l'ancienne valeur.");
              })
              .catch((e: unknown) =>
                toast.error("Modification non enregistrée", {
                  description: e instanceof Error ? e.message : String(e),
                }),
              );
          },
        },
        cancel: { label: "Garder", onClick: () => undefined },
      });
    } catch (e) {
      toast.error("Modification non enregistrée", {
        description: e instanceof Error ? e.message : String(e),
      });
    }
  };
}
