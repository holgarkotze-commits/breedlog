const historyStatuses = new Set([
  "inactive", "removed", "culled", "sold", "dead", "lost", "deceased", "transferred",
]);

export function normalizeAnimalStatus(status?: string | null): string {
  return status?.trim().toLowerCase() || "active";
}

// Treat unknown values as active so malformed imports cannot bypass the cap.
export function countsAsActive(status?: string | null): boolean {
  return !historyStatuses.has(normalizeAnimalStatus(status));
}
