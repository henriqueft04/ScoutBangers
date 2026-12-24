/**
 * Format an ISO timestamp as a long-form locale date. Used for the
 * "Inscreveu-se em …" line under profile headers.
 */
export function formatJoinDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-PT", {
    year: "numeric",
    month: "long",
    day: "numeric",
  })
}
