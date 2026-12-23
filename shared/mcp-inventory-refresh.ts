/** The MCP management screen reads registrations before any health check. */
export async function readMcpManagementInventory<T, S>(ports: {
  listInstalled(): Promise<T[]>;
  status(): Promise<S[]>;
}, probeStatus: boolean, onInstalled: (rows: T[]) => void = () => {}): Promise<[T[], S[] | null]> {
  // The registrations are one read of the store; a health check reaches every server and takes as long as the slowest one. What is
  // installed is told at once: before, the screen offered to add tools that were already there while it waited. A check that
  // fails leaves the list standing with nothing checked (null).
  const installed = ports.listInstalled().then((rows) => { onInstalled(rows); return rows; });
  if (!probeStatus) return [await installed, null];
  const status = Promise.resolve().then(() => ports.status()).catch(() => null);
  return [await installed, await status];
}
