export type IntercoRelation = {
  id: string;
  fromCode: string;
  toCode: string;
  label: string;
  matchNames: string[];
};

export type IntercoElimination = {
  eliminatedCa: number;
  eliminatedCharges: number;
  clientCount: number;
  supplierCount: number;
};

export function defaultIntercoRelations(): IntercoRelation[] {
  return [
    {
      id: "meselec-mestp",
      fromCode: "MESELEC",
      toCode: "MESTP",
      label: "Sous-traitance MESELEC ↔ MESTP",
      matchNames: ["mestp", "meselec", "mes elec", "mes tp"],
    },
    {
      id: "meselec-mestertiaire",
      fromCode: "MESELEC",
      toCode: "MESTERTIAIRE",
      label: "Sous-traitance MESELEC ↔ MESTERTIAIRE",
      matchNames: ["mestertiaire", "mes tertiaire", "meselec"],
    },
  ];
}
