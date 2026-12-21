import { defaultStoreForCode } from "@/finance/lib/dafTypes";
import { associerComptesSalaries, comptesSalaries } from "@/finance/lib/treso/comptesSalaries";
import { buildEntiteFlux, buildTresoContext, netsDejaPayes } from "@/finance/lib/treso/engine";
import { DEFAULT_TRESO_REGLAGES } from "@/finance/lib/treso/types";
import { assert, procheDe } from "./assert";

type Rows = Parameters<typeof netsDejaPayes>[1];

function store(labels: Array<[string, number]>) {
  return {
    ...defaultStoreForCode("TEST"),
    bankTransactions: labels.map(([label, amount], i) => ({
      id: String(i),
      date: "2026-11-02",
      amount,
      label,
    })),
  } as ReturnType<typeof defaultStoreForCode>;
}

const rows = [
  { id: "khaled", label: "Khaled Adam", montant: 1800 },
  { id: "bader", label: "Bader MESTARI", montant: 2100 },
  { id: "brahim", label: "Brahim MESTARI", montant: 1400 },
] as unknown as Rows;

export const tests = {
  "nom incomplet dans le virement : rattaché au seul salarié possible"() {
    const payes = netsDejaPayes(
      store([
        ["Virement pour ABDULKARIM KHALED", -1294.1],
        ["Virement pour ABDULKARIM KHALED", -1642.41],
      ]),
      rows,
      "2026-11-05",
      new Set(),
    );
    procheDe(payes.get("khaled") ?? 0, 2936.51, "Khaled");
  },

  "nom partiel commun à deux salariés : pas rattaché"() {
    const payes = netsDejaPayes(
      store([["Virement pour MESTARI", -1400]]),
      rows,
      "2026-11-05",
      new Set(),
    );
    assert.equal(payes.size, 0);
  },

  "nom complet : rattaché au bon salarié"() {
    const payes = netsDejaPayes(
      store([["Virement pour BRAHIM MESTARI", -1400]]),
      rows,
      "2026-11-05",
      new Set(),
    );
    procheDe(payes.get("brahim") ?? 0, 1400, "Brahim");
  },

  "faute de frappe dans le virement : MOHAMMED BIRTH pour Mohamed BRITH"() {
    const payes = netsDejaPayes(
      store([["Virement pour MOHAMMED BIRTH", -995.45]]),
      [{ id: "brith", label: "Mohamed BRITH", montant: 983 }] as unknown as Rows,
      "2026-11-05",
      new Set(),
    );
    procheDe(payes.get("brith") ?? 0, 995.45, "Brith");
  },

  "comptes 421 : chaque salarié Suivi relié à son compte, Bader sans compte"() {
    const st = storeComptes();
    const lies = associerComptesSalaries(st.payrollLines, comptesSalaries(st));
    assert.equal(lies.get("suivi:khaled")?.numero, "421ABDUL");
    assert.equal(lies.get("suivi:nordine")?.numero, "421GHEN");
    assert.equal(lies.get("suivi:brith")?.numero, "421BRIT");
    assert.equal(lies.get("suivi:bader"), undefined);
  },

  "comptes 421 : virement d'un autre Mestari pas pris pour Bader"() {
    const st = storeComptes([
      ["Virement pour MOHAMMED MESTARI", -600],
      ["Virement pour ABDULKARIM KHALED", -1294.1],
      ["Virement pour NOUR ALLAH GHENAI", -1761.63],
    ]);
    const rows = st.payrollLines.map((l) => ({ id: l.id, label: l.fullName, montant: 1500 }));
    const payes = netsDejaPayes(st, rows as unknown as Rows, "2026-11-05", new Set());
    procheDe(payes.get("suivi:khaled") ?? 0, 1294.1, "Khaled");
    procheDe(payes.get("suivi:nordine") ?? 0, 1761.63, "Nordine");
    assert.equal(payes.get("suivi:bader"), undefined);
  },

  "Elias : virement 1847,86 € consomme le net prévu 1800 € (écart banque vs Suivi)"() {
    const payes = netsDejaPayes(
      store([["Virement pour ELIAS YOUSFI", -1847.86]]),
      [{ id: "suivi:elias", label: "Elias YOUSFI", montant: 1800 }] as unknown as Rows,
      "2026-11-05",
      new Set(),
    );
    procheDe(payes.get("suivi:elias") ?? 0, 1847.86, "Elias");
  },

  "compte 421 orphelin (libellé trop court) : repli sur le nom du virement"() {
    // 421 « ELIAS » matche le virement mais ne peut pas être lié à « Elias YOUSFI »
    // (il faut 2 jetons) : sans repli, le paiement était perdu et le prévisionnel restait.
    const st = storeEliasOrphelin();
    const payes = netsDejaPayes(
      st,
      [{ id: "suivi:elias", label: "Elias YOUSFI", montant: 1800 }] as unknown as Rows,
      "2026-11-05",
      new Set(),
    );
    procheDe(payes.get("suivi:elias") ?? 0, 1847.86, "Elias via repli nom");
  },

  "Elias payé le 2 : plus de prévisionnel net 10/2026 le 5 (même avec 421 orphelin)"() {
    const ctx = buildTresoContext("2026-11-03");
    const flux = buildEntiteFlux(
      {
        code: "MESELEC",
        store: storeEliasOrphelin(),
        reglages: DEFAULT_TRESO_REGLAGES,
        manuels: [],
        ajustements: {},
      },
      ctx,
    );
    const oct = flux.filter(
      (f) => f.source === "social" && f.categorie === "salaires" && /net 10\/2026/.test(f.libelle),
    );
    assert.equal(oct.length, 0, `prévisionnel oct encore présent : ${oct.map((f) => f.libelle)}`);
    const bank = flux.filter((f) => f.source === "banque" && /ELIAS YOUSFI/i.test(f.libelle));
    assert.equal(bank.length, 1);
    procheDe(bank[0]?.montant ?? 0, 1847.86, "virement banque");
  },

  "Younes Suivi ↔ YOUNOUSSE banque/421 : consomme le net malgré les autres Mestari"() {
    const st = {
      ...store([
        ["Virement pour YOUNOUSSE MESTARI", -1820],
        ["Virement pour BADER MESTARI", -1241],
      ]),
      payrollLines: [
        ligne("younes", "Younes MESTARI", 1800),
        ligne("bader", "Bader MESTARI", 1241),
        ligne("brahim", "Brahim MESTARI", 1400),
      ],
      trialBalanceRowsByMonth: {
        "2026-10": [
          { number: "421MYOU", label: "MESTARI YOUNOUSSE", debits: "0", credits: "0" },
          { number: "421BRAH", label: "MESTARI BRAHIM", debits: "0", credits: "0" },
          { number: "421MOHAM", label: "MESTARI MOHAMMED", debits: "0", credits: "0" },
        ],
      },
    } as ReturnType<typeof defaultStoreForCode>;
    const rows = st.payrollLines.map((l) => ({
      id: l.id,
      label: l.fullName,
      montant: l.netMonthly,
    }));
    const payes = netsDejaPayes(st, rows as unknown as Rows, "2026-11-05", new Set());
    procheDe(payes.get("suivi:younes") ?? 0, 1820, "Younes via YOUNOUSSE");
    procheDe(payes.get("suivi:bader") ?? 0, 1241, "Bader");
    assert.equal(payes.get("suivi:brahim"), undefined);
  },

  "Younes sans 421 : virement YOUNOUSSE rattaché au bon Mestari (pas Bader)"() {
    const payes = netsDejaPayes(
      store([["Virement pour YOUNOUSSE MESTARI", -1820]]),
      [
        { id: "suivi:younes", label: "Younes MESTARI", montant: 1800 },
        { id: "suivi:bader", label: "Bader MESTARI", montant: 1241 },
      ] as unknown as Rows,
      "2026-11-05",
      new Set(),
    );
    procheDe(payes.get("suivi:younes") ?? 0, 1820, "Younes");
    assert.equal(payes.get("suivi:bader"), undefined);
  },
};

function ligne(id: string, fullName: string, netMonthly: number) {
  return {
    id: `suivi:${id}`,
    fullName,
    category: "",
    sector: "",
    status: "Actif",
    netMonthly,
    active: true,
  } as const;
}

function storeEliasOrphelin() {
  return {
    ...store([["Virement pour ELIAS YOUSFI", -1847.86]]),
    payrollLines: [
      {
        id: "suivi:elias",
        fullName: "Elias YOUSFI",
        category: "",
        sector: "",
        status: "Actif",
        netMonthly: 1800,
        monthly: { "2026-10": 1800, "2026-11": 1800 },
        source: "suivi" as const,
        active: true,
      },
    ],
    socialEngineMode: "rates" as const,
    trialBalanceRowsByMonth: {
      "2026-10": [{ number: "421ELI", label: "ELIAS", debits: "0", credits: "0" }],
    },
  } as ReturnType<typeof defaultStoreForCode>;
}

function storeComptes(tx: Array<[string, number]> = []) {
  const ligne = (id: string, fullName: string) =>
    ({
      id: `suivi:${id}`,
      fullName,
      category: "",
      sector: "",
      status: "Actif",
      netMonthly: 1500,
      active: true,
    }) as const;
  const compte = (number: string, label: string) => ({ number, label, debits: "0", credits: "0" });
  return {
    ...store(tx),
    payrollLines: [
      ligne("khaled", "Khaled Adam"),
      ligne("nordine", "Nordine Nour-Allah"),
      ligne("brith", "Mohamed BRITH"),
      ligne("bader", "Bader MESTARI"),
    ],
    trialBalanceRowsByMonth: {
      "2026-10": [
        compte("421", "PERSONNEL : REMUNERATIONS DUES"),
        compte("421ABD", "ABD EL KALED MOHAMED"),
        compte("421ABDUL", "ABDULKARIM ADAM KHALED"),
        compte("421BRIT", "BRITH MOHAMED"),
        compte("421ELG", "EL GALLOUCH NOURDINE"),
        compte("421GHEN", "GHENAI NOUR-ALLAH"),
        compte("421BRAH", "MESTARI BRAHIM"),
        compte("421MOHAM", "MESTARI MOHAMMED"),
        compte("421MYOU", "MESTARI YOUNOUSSE"),
      ],
    },
  } as ReturnType<typeof defaultStoreForCode>;
}
