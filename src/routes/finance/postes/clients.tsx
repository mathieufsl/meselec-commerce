import { createFileRoute } from "@tanstack/react-router";
import { ClientInvoicesWorkspace } from "@/finance/components/daf/ClientInvoicesWorkspace";
import type { ClientsInvoiceSearch } from "@/finance/lib/invoiceStatus";

export type ClientsSearch = ClientsInvoiceSearch & {
  invoice?: string;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export const Route = createFileRoute("/finance/postes/clients")({
  validateSearch: (search: Record<string, unknown>): ClientsSearch => {
    const out: ClientsSearch = {};
    const statusRaw = typeof search["status"] === "string" ? search["status"] : undefined;
    if (
      statusRaw === "late" ||
      statusRaw === "upcoming" ||
      statusRaw === "paid" ||
      statusRaw === "factor" ||
      statusRaw === "chase" ||
      statusRaw === "dehors"
    ) {
      out.status = statusRaw;
    }
    const client = typeof search["client"] === "string" ? search["client"].trim() : "";
    if (client) out.client = client;
    const chantier = typeof search["chantier"] === "string" ? search["chantier"].trim() : "";
    if (chantier) out.chantier = chantier;
    const invoice = typeof search["invoice"] === "string" ? search["invoice"].trim() : "";
    if (invoice) out.invoice = invoice;
    const dueMonth = typeof search["dueMonth"] === "string" ? search["dueMonth"].trim() : "";
    if (/^\d{4}-\d{2}$/.test(dueMonth)) out.dueMonth = dueMonth;
    const dueFrom = typeof search["dueFrom"] === "string" ? search["dueFrom"].trim() : "";
    if (ISO_DAY.test(dueFrom)) out.dueFrom = dueFrom;
    const dueTo = typeof search["dueTo"] === "string" ? search["dueTo"].trim() : "";
    if (ISO_DAY.test(dueTo)) out.dueTo = dueTo;
    const issuedFrom =
      typeof search["issuedFrom"] === "string" ? search["issuedFrom"].trim() : "";
    if (ISO_DAY.test(issuedFrom)) out.issuedFrom = issuedFrom;
    const issuedTo =
      typeof search["issuedTo"] === "string" ? search["issuedTo"].trim() : "";
    if (ISO_DAY.test(issuedTo)) out.issuedTo = issuedTo;
    const encFrom = typeof search["encFrom"] === "string" ? search["encFrom"].trim() : "";
    if (ISO_DAY.test(encFrom)) out.encFrom = encFrom;
    const encTo = typeof search["encTo"] === "string" ? search["encTo"].trim() : "";
    if (ISO_DAY.test(encTo)) out.encTo = encTo;
    const modeRaw = typeof search["mode"] === "string" ? search["mode"] : undefined;
    if (modeRaw === "banque" || modeRaw === "factor") out.mode = modeRaw;
    if (search["open"] === "1" || search["open"] === 1 || search["open"] === true) out.open = "1";
    if (search["open"] === "0" || search["open"] === 0) out.open = "0";
    return out;
  },
  component: ClientInvoicesWorkspace,
});
