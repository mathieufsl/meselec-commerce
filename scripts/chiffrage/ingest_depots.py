#!/usr/bin/env python3
"""Ingestion des prix des AO déposés (dossier « RMS Commerce / General / AO / 4_Déposé ») encore absents
de la base : un fichier de prix déposé par AO (BPU / DQE / DPGF), colonnes déclarées explicitement.

Usage:
  python3 scripts/chiffrage/ingest_depots.py <dossier AO> [--sql <fichier.sql>] [--json <fichier.json>]

- On lit les pièces de l'OFFRE déposée (jamais les brouillons ni le DCE vierge).
- Le BPU donne les PU ; le DQE / détail estimatif, quand il existe, donne les quantités (fusion par n° de prix).
- Chaque fichier est décrit par sa feuille, sa ligne d'en-tête et ses colonnes (0 = colonne A) :
  plus fiable qu'une détection automatique sur des cadres de réponse tous différents.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import openpyxl

sys.path.insert(0, str(Path(__file__).parent))
from ingest import dimensions_de, famille_de, norm, num, report, to_sql, txt, unite_norm  # noqa: E402

D = "4_Déposé"

SOURCES = [
    dict(code="bezons-l1", nom="Bezons — square Albert 1er, lot 1 VRD", client="Ville de Bezons", activite="vrd", ao_ref="BOAMP-26-113791-L1"),
    dict(code="bezons-l2", nom="Bezons — square Albert 1er, lot 2 éclairage", client="Ville de Bezons", activite="ep", ao_ref="BOAMP-26-113791"),
    dict(code="breteuil", nom="Breteuil — aménagement d'un parking (VRD)", client="Commune de Breteuil", activite="vrd", ao_ref="BOAMP-26-104889"),
    dict(code="chevreuse", nom="Chevreuse — accord-cadre travaux d'entretien de voirie", client="Ville de Chevreuse", activite="vrd", ao_ref="BOAMP-26-107414"),
    dict(code="clichy-l1", nom="Clichy — parc Foucault, lot 1 VRD (DPGF + dépollution)", client="Ville de Clichy-la-Garenne", activite="vrd", ao_ref="MAXIMILIEN-d7m-944688"),
    dict(code="ens-marais-l2", nom="ENS Marais du Refuge — lot 2 voiries et réseaux", client="Département (ENS Marais du Refuge)", activite="vrd", ao_ref="BOAMP-26-109322"),
    dict(code="enghien", nom="Enghien-les-Bains — fournitures électriques CFO/CFA (26-030)", client="Ville d'Enghien-les-Bains", activite="cfo", ao_ref="BOAMP-26-108416",
         note="Accord-cadre de fournitures : PU = prix de vente du matériel (catalogue), pas de pose."),
    dict(code="gennevilliers", nom="HAROPA Gennevilliers — installation et entretien EP (2026PA014)", client="HAROPA Port de Paris", activite="ep", ao_ref="BOAMP-26-101712",
         note="Total CCO avant rabais 848 076,60 € HT ; rabais par tranches de commande → 829 418,91 € HT après rabais."),
    dict(code="idfm", nom="Île-de-France Mobilités — stations d'autopartage (2026-067)", client="Île-de-France Mobilités", activite="vrd", ao_ref="BOAMP-26-111988",
         note="PU forfaitaires par station (créneau / épi) + prestations diverses avec sous-détail."),
    dict(code="les-lilas-l3", nom="Les Lilas — bd du Général Leclerc, lot 3 éclairage public", client="Ville des Lilas", activite="ep", ao_ref="BOAMP-26-104943"),
    dict(code="maisons-alfort", nom="Maisons-Alfort — travaux neufs et entretien EP / SLT / illuminations", client="Ville de Maisons-Alfort", activite="ep", ao_ref="BOAMP-26-106572",
         note="Offre en groupement MESELEC-ERI."),
    dict(code="mantes", nom="Mantes-la-Jolie — maintenance éclairage de sécurité (26S0013)", client="Ville de Mantes-la-Jolie", activite="cfo", ao_ref="BOAMP-26-105503",
         note="BAES / éclairage de sécurité des bâtiments (rangé en EP dans les dossiers)."),
    dict(code="melun", nom="Melun — aménagements de voiries (Voisenon)", client="Communauté d'agglomération Melun Val de Seine", activite="vrd", ao_ref="BOAMP-26-101016"),
    dict(code="montlignon", nom="Montlignon — entretien et travaux neufs EP / SLT / illuminations", client="Ville de Montlignon", activite="ep", ao_ref="BOAMP-26-101043"),
    dict(code="oasis", nom="Paris — cours Oasis (bordereau des prix plafonds)", client="Ville de Paris (PariSeine)", activite="vrd", ao_ref="BOAMP-26-108549"),
    dict(code="saint-gratien", nom="Saint-Gratien — modernisation de l'éclairage public (27T0003)", client="Ville de Saint-Gratien", activite="ep", ao_ref="BOAMP-26-112765"),
    dict(code="thelloise-tf", nom="Thelloise — réhabilitation réseaux d'assainissement, tranche ferme (fonte)", client="Communauté de communes Thelloise", activite="vrd", ao_ref="BOAMP-26-96361",
         note="Solution de base fonte. Une variante grès a aussi été déposée (non importée)."),
    dict(code="thelloise-to", nom="Thelloise — réhabilitation réseaux d'assainissement, tranche optionnelle (fonte)", client="Communauté de communes Thelloise", activite="vrd", ao_ref="BOAMP-26-96361",
         note="Solution de base fonte. Une variante grès a aussi été déposée (non importée)."),
    dict(code="voh-l3", nom="Val d'Oise Habitat — lot 3 fournitures électricité", client="Val d'Oise Habitat", activite="cfo", ao_ref="AWS-MPI-pub-2026294803",
         note="Fournitures au conditionnement (pas de pose)."),
    dict(code="vexin", nom="Vexin Val de Seine — accord-cadre travaux d'investissement voirie", client="Communauté de communes Vexin Val de Seine", activite="vrd", ao_ref="BOAMP-26-103191"),
]

# Corrige les liens AO des sources importées par ingest_rms.py (Évry pointait sur l'AO illuminations).
LIENS_AO = {"evry-l1": "BOAMP-26-104965", "evry-l2": "BOAMP-26-104965", "compans-l1": "BOAMP-26-103695",
            "fontenay": "26108", "grigny-l1": "BOAMP-26-103684", "grigny-l2": "BOAMP-26-103684-L2", "coye": "BOAMP-26-94024"}

# Tables : (chemin relatif, feuille, ligne d'en-tête, colonnes, options)
#   colonnes : num, des, u, pu, q, mt, det (liste) ; options : section (préfixe), unite (par défaut)
T = dict
FILES: dict[str, dict] = {
    "bezons-l1": T(bpu=[("Bezons_VRD_EP/DEPOT/OFFRE BEZONS VRD/914 - Bezons - Square Albert 1er - DCE C - DPGF Lot 1 V2.xlsx",
                         "DPGF SQUARE LOT 1", 11, T(num=1, des=2, u=3, q=4, pu=5, mt=6), {})]),
    "bezons-l2": T(bpu=[("Bezons_VRD_EP/DEPOT/OFFRE BEZONS EP/914 - Bezons - Square Albert 1er - DCE C - DPGF Lot 2 V2.xlsx",
                         "DPGF SQUARE LOT 2", 11, T(num=1, des=2, u=3, q=4, pu=5, mt=6), {})]),
    "breteuil": T(bpu=[("Breteuil_VRD/4_réponse/DEPOT/MESELEC_BRETEUIL_VRD_Depot/2_OFFRE/04_DQE_MESELEC.xlsx",
                        "DQE", 3, T(num=0, des=1, u=2, pu=3, q=5, mt=6), {})]),
    "chevreuse": T(bpu=[("CHEVREUSE_VRD/4_Réponse/2_OFFRE/01_BPU_MESELEC.xlsx", "BPU AC", 8, T(num=0, des=1, u=2, pu=3), {})]),
    "clichy-l1": T(bpu=[("Clichy_VRD/4_reponse/2_OFFRE/03_DPGF_Lot1_VRD_MESELEC.xls", 0, 4, T(num=0, des=1, u=2, pu=3, q=4, mt=5), {"section": "DPGF VRD"}),
                        ("Clichy_VRD/4_reponse/2_OFFRE/02_BPU_Pollution_MESELEC.xls", 0, 3, T(num=0, des=1, u=2, pu=4), {"section": "BPU dépollution"})],
                   dqe=[("Clichy_VRD/4_reponse/2_OFFRE/04_DQE_Pollution_MESELEC.xls", 0, 3, T(num=0, des=1, u=2, q=3, pu=4, mt=5), {"section": "BPU dépollution"})]),
    "ens-marais-l2": T(bpu=[("ENS Marais du Refuge_VRD/LOT 2 VRD/4_Réponse/2_OFFRE/02_DPGF_LOT2_MARAIS_DU_REFUGE.xlsx",
                             "DPGF-LOT 2", 5, T(num=1, des=2, u=3, q=4, pu=5, mt=6), {}),
                            ("ENS Marais du Refuge_VRD/LOT 2 VRD/4_Réponse/2_OFFRE/02_DPGF_LOT2_MARAIS_DU_REFUGE.xlsx",
                             "Détails des plantations", 2, T(num=0, des=[1, 2, 3, 4, 5], pu=6, q=8, mt=9), {"section": "Plantations", "unite": "u"})]),
    "enghien": T(bpu=[("Enghien-les-Bains_CFO_CFA/DEPOT_MESELEC/OFFRE/02_BPU-DQE_26-030_MESELEC.xlsx",
                       "BPU", 4, T(num=0, des=1, u=4, pu=5, q=8, mt=9, det=[2, 3]), {})]),
    "gennevilliers": T(bpu=[("Gennevilliers_EP/4_Réponse/DEPOT_2026PA014/2_OFFRE/02_2026PA014_BP_MESELEC.xlsx", "Edi_Dest", 9, T(num=0, des=1, u=2, pu=3), {})],
                       dqe=[("Gennevilliers_EP/4_Réponse/DEPOT_2026PA014/2_OFFRE/03_2026PA014_CCO_MESELEC.xlsx", "Edi_Dest", 6, T(num=0, des=1, u=2, pu=3, q=4, mt=5), {})]),
    "les-lilas-l3": T(bpu=[("Les-Lilas_EP/4_Réponse/1_DEPOT/14_DQE_Lot3_MESELEC.xlsx", "DQE LOT 3", 9, T(num=0, des=2, u=4, q=5, pu=6, mt=7), {})]),
    "maisons-alfort": T(bpu=[("Maisons-Alfort_EP/réponse/2_Offre/03_BPU_MESELEC-ERI.xlsx", s, h, T(num=0, des=1, u=2, pu=3), {})
                             for s, h in (("MAINTENANCE PREV - SYST", 3), ("MAINTENANCE CURATIVE + Tx NEUFS", 5), ("ILLUMINATIONS", 12))],
                        dqe=[("Maisons-Alfort_EP/réponse/2_Offre/04_DQE_MESELEC-ERI.xlsx", s, h, T(num=0, des=1, u=2, q=3, pu=4, mt=5), {})
                             for s, h in (("Estimatif préventive", 7), (" Estimatif curative EP", 7), ("Estimatif curative SLT", 8),
                                          ("Estimatif travaux neufs", 8), ("Estimatif illum", 7))]),
    "mantes": T(bpu=[("Mantes la Jolie_EP/4_Réponse/2_OFFRE/6_26S0013_BPU_MESELEC.xlsx", "BPU", 3, T(num=0, des=1, pu=3), {"unite": "u"}),
                     ("Mantes la Jolie_EP/4_Réponse/2_OFFRE/5_26S0013_DPGF_MESELEC.xls", "DPGF", 2, T(num=0, des=[1, 2], q=3, pu=4, mt=5),
                      {"section": "DPGF maintenance annuelle par bâtiment", "unite": "ft", "prefix": "DPGF-"})],
                dqe=[("Mantes la Jolie_EP/4_Réponse/2_OFFRE/7_26S0013_DQE_MESELEC.xlsx", "DQE", 2, T(num=0, des=1, q=3, pu=4, mt=5), {"unite": "u"})]),
    "melun": T(bpu=[("Melun_VRD/4_Réponse/2_OFFRE/02_MESELEC_BPU_Melun_VRD.xlsx", 0, 6, T(num=0, des=1, pu=2), {})],
               dqe=[("Melun_VRD/4_Réponse/2_OFFRE/03_MESELEC_DQE_Melun_VRD.xlsx", "DQE", 2, T(num=0, des=1, u=2, pu=3, q=4, mt=5), {})]),
    "montlignon": T(bpu=[("Montlignon_EP/4_Réponse/Dépôt/11_BPU_DPGF_Montlignon_2026 VF.xlsx", s, 4, T(num=0, des=1, u=2, pu=3), {"section": lbl, "prefix": p})
                         for s, lbl, p in (("DPGF ENTRETIEN EP et SLT", "DPGF entretien EP et SLT", "E"),
                                           ("BPU TRAVAUX NEUF EP et SLT", "BPU travaux neufs EP et SLT", "T"),
                                           ("BPU ILLUMINATION", "BPU illuminations", "I"))]),
    "oasis": T(bpu=[("Oasis_VRD/4_Réponse/DEPOT_OASIS_MESELEC/2_OFFRE/02_Pieces_financieres_BPP_DE_MESELEC.xls", "BPP", 7, T(num=0, des=1, det=[2], u=3, pu=4), {})],
               dqe=[("Oasis_VRD/4_Réponse/DEPOT_OASIS_MESELEC/2_OFFRE/02_Pieces_financieres_BPP_DE_MESELEC.xls", "DE", 7, T(num=0, des=1, u=2, q=3, pu=4, mt=5), {})]),
    "saint-gratien": T(bpu=[("Saint Gratien_EP/4_réponse/2_OFFRE/27T0003_04_BPU_MESELEC.xlsx", "BPU", 6, T(num=0, des=1, u=2, pu=3), {})],
                       dqe=[("Saint Gratien_EP/4_réponse/2_OFFRE/27T0003_05_DQE_MESELEC.xlsx", "DQE", 6, T(num=0, des=1, u=2, q=3, pu=4, mt=5), {})]),
    "thelloise-tf": T(bpu=[("Thelloise_VRD/DEPOT_MESELEC_Thelloise_VRD/OFFRE/01_SOLUTION_BASE_FONTE/02_BPU_DQE_FONTE_Tranche_ferme_MESELEC.xlsx",
                            "BPU", 11, T(num=1, des=2, u=3, pu=4), {})],
                      dqe=[("Thelloise_VRD/DEPOT_MESELEC_Thelloise_VRD/OFFRE/01_SOLUTION_BASE_FONTE/02_BPU_DQE_FONTE_Tranche_ferme_MESELEC.xlsx",
                            "DQE GLOBAL", 9, T(num=1, des=2, u=3, pu=4, q=5, mt=6), {})]),
    "thelloise-to": T(bpu=[("Thelloise_VRD/DEPOT_MESELEC_Thelloise_VRD/OFFRE/01_SOLUTION_BASE_FONTE/03_BPU_DQE_FONTE_Tranche_optionnelle_MESELEC.xlsx",
                            "BPU", 11, T(num=1, des=2, u=3, pu=4), {})],
                      dqe=[("Thelloise_VRD/DEPOT_MESELEC_Thelloise_VRD/OFFRE/01_SOLUTION_BASE_FONTE/03_BPU_DQE_FONTE_Tranche_optionnelle_MESELEC.xlsx",
                            "DQE_Fonte et enrobé pleine larg", 10, T(num=1, des=2, u=3, pu=4, q=5, mt=6), {})]),
    "voh-l3": T(bpu=[("ValdOiseHabitat_L3_Electricite/5_Depot_final/2_OFFRE_LOT3/02_BPU_Lot3_MESELEC.xlsx", 0, 3, T(num=0, des=1, det=[2, 4], u=3, pu=5), {})]),
    "vexin": T(bpu=[("Vexin_VRD/4_Réponse/DEPOT/2_OFFRE/06_DQE_MESELEC.xlsx", "DQE chiffre", 3, T(num=0, des=1, u=2, pu=3, q=4, mt=5), {})]),
}

UNITES_EXTRA = {"journee": "j", "jour": "j", "station": "station", "a l'unite": "u", "metre": "ml", "f": "ft", "forf": "ft",
                "forfait annuel": "ft/an", "hr": "h", "heure": "h", "t": "t", "tonne": "t", "point": "u", "semaine": "sem", "ens.": "ens"}
SKIP = re.compile(r"^(total|sous[ -]?total|montant|report|tva|prix total|le \d)", re.I)

_TMP: Path | None = None


def xlsx_of(path: Path) -> Path:
    """Les .xls sont convertis en .xlsx (LibreOffice) ; les .xlsx sont recalculés pour avoir les valeurs en cache."""
    global _TMP
    if _TMP is None:
        _TMP = Path(tempfile.mkdtemp(prefix="ingest_depots_"))
    out = _TMP / f"{abs(hash(str(path)))}" / (path.stem + ".xlsx")
    if not out.exists():
        out.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["soffice", "--headless", "--calc", "--convert-to", "xlsx", "--outdir", str(out.parent), str(path)],
                       capture_output=True, timeout=240)
    if out.exists():
        return out
    if path.suffix.lower() == ".xls":
        raise SystemExit(f"Conversion LibreOffice impossible : {path}")
    return path


_WB: dict[Path, openpyxl.Workbook] = {}


def rows_of(path: Path, sheet: str | int):
    if path not in _WB:
        _WB[path] = openpyxl.load_workbook(xlsx_of(path), data_only=True)
    wb = _WB[path]
    ws = wb[sheet] if isinstance(sheet, str) else wb.worksheets[sheet]
    for i, r in enumerate(ws.iter_rows(values_only=True), 1):
        yield i, list(r) + [None] * 30


def unite(v: object, default: str | None) -> str | None:
    t = txt(v)
    if not t:
        return default
    return UNITES_EXTRA.get(norm(t)) or unite_norm(t) or default


def code(v: object) -> str:
    if isinstance(v, float) and not v.is_integer():
        return f"{v:.2f}"
    if isinstance(v, float):
        return str(int(v))
    return txt(v)


def parse_table(root: Path, spec: tuple) -> list[dict]:
    rel, sheet, hdr, c, opt = spec
    f = root / D / rel
    out: list[dict] = []
    stack: dict[int, str] = {}
    last: dict | None = None
    for i, r in rows_of(f, sheet):
        if i <= hdr:
            continue
        cols = c["des"] if isinstance(c["des"], list) else [c["des"]]
        raw = str(r[cols[0]]) if r[cols[0]] is not None else ""
        lines = [txt(x) for x in raw.split("\n") if txt(x)]
        des = " — ".join(t for t in [lines[0] if lines else ""] + [txt(r[k]) for k in cols[1:]] if t)
        numero = code(r[c["num"]]) if "num" in c else ""
        pu = num(r[c["pu"]]) if "pu" in c else None
        u = unite(r[c["u"]], opt.get("unite")) if "u" in c else opt.get("unite")
        if not des and not numero:
            continue
        if not des and pu is None and len(numero) > 12 and re.match(r"^\d+\s*[.-]\s*\D", numero):
            stack = {0: numero}  # intitulé de chapitre écrit dans la colonne des numéros (Oasis)
            last = None
            continue
        if SKIP.match(des) or SKIP.match(numero) or numero.startswith("TMP_"):
            continue
        if pu is not None and pu > 0 and des:
            if u == "%" or "remise" in norm(txt(r[c["u"]]) if "u" in c else ""):
                continue  # taux de remise catalogue : pas un prix
            q = num(r[c["q"]]) if "q" in c else None
            mt = num(r[c["mt"]]) if "mt" in c else None
            det = [lines[1:] and " ".join(lines[1:])] + [txt(r[k]) for k in c.get("det", [])]
            section = " > ".join(([opt["section"]] if opt.get("section") else []) + [v for _, v in sorted(stack.items())])
            last = {
                "numero": (opt.get("prefix", "") + numero) if numero else None, "section": section or None,
                "designation": des[:500], "unite": u, "quantite": q if q else None, "pu_ht": round(pu, 4),
                "montant_ht": round(mt, 2) if mt else None,
                "detail": " | ".join(t for t in det if t)[:800] or None,
                "fichier": f.name, "feuille": sheet if isinstance(sheet, str) else None, "ligne": i,
            }
            out.append(last)
        elif pu is None and des and len(des) <= 160:
            if numero and re.match(r"^[\w.]+$", numero):
                d = numero.count(".") + 1 if re.match(r"^[\d.]+$", numero) else len(re.findall(r"[.\s]", numero)) + 1
                stack = {k: v for k, v in stack.items() if k < d}
                stack[d] = des
                last = None
            elif not numero and (des.isupper() or (not last and len(des) <= 80)):
                stack = {k: v for k, v in stack.items() if k < 50}
                stack[50] = des
                last = None
            elif last is not None and not numero and len(lines) == 1 and last.get("detail") is None:
                last["detail"] = des  # première ligne du descriptif sous le prix
    return out


# ------------------------------------------------------------------ IDFM (matrice stations + sous-détail)
def parse_idfm(root: Path, warns: list[str]) -> list[dict]:
    o = root / D / "Île-de-France Mobilités_VRD/Réponse/2_Offre"
    bpu = o / "2026-067_03_BPU_MESELEC.xlsx"
    out: list[dict] = []
    for sheet in [s for s in openpyxl.load_workbook(bpu, read_only=True).sheetnames if s.upper().startswith("BPU")]:
        typ = sheet.split("-", 1)[-1].strip()
        phase = None
        for i, r in rows_of(bpu, sheet):
            if i <= 5:
                continue
            d0 = txt(r[0])
            if d0.upper().startswith("PHASE"):
                phase = d0.capitalize()
            for ref_c, u_c, pu_c, pose in ((2, 3, 4, "créneau"), (7, 8, 9, "épi ou bataille")):
                pu = num(r[pu_c])
                if pu and pu > 0 and txt(r[ref_c]):
                    out.append({"numero": re.sub(r"\s*\(.*$", "", txt(r[ref_c])), "section": " > ".join(x for x in (typ, phase) if x),
                                "designation": f"{d0} ({pose})"[:500], "unite": unite(r[u_c], "station"),
                                "quantite": None, "pu_ht": pu, "montant_ht": None, "detail": None,
                                "fichier": bpu.name, "feuille": sheet, "ligne": i})
    out += parse_table(root, (str(bpu.relative_to(root / D)), "Prestations diverses", 5, T(num=0, des=1, u=2, pu=3), {"section": "Prestations diverses"}))
    # sous-détail : MO (temps, coût), matériel, fournitures + consommables, frais divers et marge
    sd = o / "2026-067_05_Annexe4_Sous_detail_prix_MESELEC.xlsx"
    deco: dict[str, dict] = {}
    for i, r in rows_of(sd, 0):
        n = code(r[0])
        if i > 6 and n and num(r[9]):
            deco[n] = {"heures_mo": num(r[2]), "mo_ht": num(r[3]), "materiel_ht": num(r[4]),
                       "fourniture_ht": round((num(r[5]) or 0) + (num(r[6]) or 0), 4) or None,
                       "frais_generaux_ht": num(r[7]), "pu_sd": num(r[9])}
    ok = 0
    for p in out:
        d = deco.get(p["numero"] or "")
        if not d:
            continue
        if abs(d["pu_sd"] - p["pu_ht"]) > 0.02:
            warns.append(f"idfm n°{p['numero']} : PU sous-détail {d['pu_sd']} ≠ BPU {p['pu_ht']}")
            continue
        p.update({k: v for k, v in d.items() if k != "pu_sd"}, decomposition_origine="sous_detail")
        ok += 1
    warns.append(f"idfm : {ok} prix décomposés par le sous-détail")
    return out


def merge_dqe(base: list[dict], dqe: list[dict]) -> int:
    """Quantités du DQE reportées sur le BPU (n° de prix + PU) ; un prix présent dans plusieurs onglets du DQE
    (Maisons-Alfort : curatif et travaux neufs) voit ses quantités additionnées."""
    idx: dict[tuple, dict] = {}
    for b in base:
        if b.get("numero"):
            idx.setdefault((b["numero"], round(b["pu_ht"], 2)), b)
    n = 0
    for q in dqe:
        b = idx.get((q.get("numero"), round(q["pu_ht"], 2)))
        if b is None:
            rest = [x for x in base if norm(x["designation"])[:50] == norm(q["designation"])[:50] and abs(x["pu_ht"] - q["pu_ht"]) <= 0.02]
            b = rest[0] if rest else None
        if b is None:
            base.append({**q, "detail": "ligne du DQE absente du BPU"})
            continue
        if q.get("quantite"):
            b["quantite"] = round((b.get("quantite") or 0) + q["quantite"], 4) if b.get("_dqe") else q["quantite"]
            b["montant_ht"] = round((b.get("montant_ht") or 0) + (q.get("montant_ht") or q["quantite"] * q["pu_ht"]), 2) if b.get("_dqe") \
                else (q.get("montant_ht") or round(q["quantite"] * q["pu_ht"], 2))
            b["_dqe"] = True
        n += 1
    return n


# ------------------------------------------------------------------ assemblage
def build(root: Path) -> tuple[list[dict], dict[str, list[dict]], list[str]]:
    warns: list[str] = []
    P: dict[str, list[dict]] = {}
    for s in SOURCES:
        k = s["code"]
        if k == "idfm":
            P[k] = parse_idfm(root, warns)
            continue
        spec = FILES[k]
        rows = [p for t in spec["bpu"] for p in parse_table(root, t)]
        for t in spec.get("dqe", []):
            dqe = parse_table(root, t)
            before = len(rows)
            n = merge_dqe(rows, dqe)
            for p in rows:  # le DQE complète l'unité quand le BPU n'en a pas (Melun)
                if not p.get("unite"):
                    m = next((d for d in dqe if d.get("numero") == p.get("numero") and d.get("unite")), None)
                    p["unite"] = m["unite"] if m else None
            if len(rows) > before:
                warns.append(f"{k} : {len(rows) - before} lignes du DQE absentes du BPU ({t[0].split('/')[-1]})")
            if n < len(dqe) - (len(rows) - before):
                warns.append(f"{k} : {len(dqe) - n} lignes DQE non rapprochées")
        P[k] = rows
    for code_, rows in P.items():
        seen: set[tuple] = set()
        for r in rows:
            key = (r.get("numero"), norm(r["designation"])[:60], r["pu_ht"])
            if key in seen:
                warns.append(f"{code_} : doublon n°{r.get('numero')} {r['designation'][:40]}")
            seen.add(key)
        for k, r in enumerate(rows):
            r["ordre"] = k
            r["famille"] = r.get("famille") or famille_de(r["designation"], r.get("section") or "")
            r["dimensions"] = dimensions_de(r["designation"])
            r.setdefault("decomposition_origine", None)
            r.pop("_dqe", None)
    return SOURCES, P, warns


def main() -> None:
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    sql_out = args[args.index("--sql") + 1] if "--sql" in args else None
    json_out = args[args.index("--json") + 1] if "--json" in args else None
    sources, P, warns = build(Path(args[0]))
    report(sources, P, warns)
    for s in sources:
        r = P[s["code"]]
        print(f"  {s['code']:15} total HT (lignes avec quantité) : {sum(x.get('montant_ht') or 0 for x in r):14,.2f}")
    if json_out:
        Path(json_out).write_text(json.dumps(P, ensure_ascii=False, indent=1, default=str))
    if sql_out:
        sql = to_sql(sources, P, header="scripts/chiffrage/ingest_depots.py — AO déposés (dossier RMS Commerce)")
        sql += "\n-- Liens AO des sources RMS Commerce importées le 18/11\n" + "".join(
            f"update public.chiffrage_sources set ao_id = (select id from public.appels_offres where reference = '{ref}' limit 1) "
            f"where code = '{c}';\n" for c, ref in LIENS_AO.items())
        Path(sql_out).write_text(sql)
        print(f"\nSQL écrit : {sql_out}")


if __name__ == "__main__":
    main()
