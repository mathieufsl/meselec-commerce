export function daysBetweenInvoice(isoDate: string, now = new Date()): number {
  const d = new Date(isoDate.slice(0, 10));
  if (Number.isNaN(d.getTime())) return 0;
  return Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
}
