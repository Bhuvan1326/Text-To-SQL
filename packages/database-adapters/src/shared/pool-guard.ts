export function guardPoolErrors(emitter: NodeJS.EventEmitter, label: string): void {
  emitter.on("error", (err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    process.emitWarning(`[${label}] idle connection error: ${msg}`, "QueryPilotAdapter");
  });
}
