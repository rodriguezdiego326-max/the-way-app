// Forward the same signal to fetch as well. This bounds awaits (including
// signing/body reads) and ignores late completions; it does not claim that
// cancellation rolls back server work or stops WebCrypto already in flight.
export async function waitWithSignal<T>(
  operation: PromiseLike<T>, signal?: AbortSignal,
): Promise<T> {
  if (!signal) return await operation;
  return await new Promise<T>((resolve, reject) => {
    const aborted = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", aborted, { once: true });
    Promise.resolve(operation).then(
      value => {
        signal.removeEventListener("abort", aborted);
        if (signal.aborted) aborted(); else resolve(value);
      },
      error => { signal.removeEventListener("abort", aborted); reject(error); },
    );
    if (signal.aborted) aborted();
  });
}
