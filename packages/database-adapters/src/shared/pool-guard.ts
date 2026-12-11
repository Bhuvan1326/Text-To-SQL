/**
 * Attaches a process-safe 'error' listener to a driver pool/client emitter.
 *
 * node-postgres, mysql2, node-oracledb and the MongoDB driver surface idle
 * pooled-connection failures as 'error' events. An EventEmitter 'error'
 * event with no listener throws and crashes the process — a remote database
 * outage (restart, partition, admin shutdown) must degrade queries, not kill
 * the API. Failures on checked-out connections still reject their queries
 * normally; this only covers idle-client errors.
 *
 * Warnings go through process.emitWarning so they land on stderr and in
 * container logs without pulling in a logger dependency.
 */
export function guardPoolErrors(emitter: NodeJS.EventEmitter, label: string): void {
  emitter.on("error", (err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    process.emitWarning(`[${label}] idle connection error: ${msg}`, "QueryPilotAdapter");
  });
}
