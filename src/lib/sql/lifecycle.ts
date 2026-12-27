export class SqlWorkerError extends Error {
  readonly code: "initialization_timeout" | "query_timeout" | "disposed";
  constructor(
    code: "initialization_timeout" | "query_timeout" | "disposed",
    message: string,
  ) {
    super(message);
    this.name = "SqlWorkerError";
    this.code = code;
  }
}

export function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new Error("The SQL worker was abandoned.");
}

export function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortReason(signal);
}

// DuckDB promises may remain pending after their worker is terminated.
export function withAbort<T>(
  work: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortReason(signal));
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    work.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        cleanup();
        reject(error);
      },
    );
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
}
