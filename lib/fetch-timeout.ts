type TimeoutPredicate = (input: RequestInfo | URL) => boolean;

function createTimeoutError(message = "The request timed out."): DOMException | Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException(message, "TimeoutError");
  }
  const error = new Error(message);
  error.name = "TimeoutError";
  return error;
}

/** Adds an abortable deadline only to requests selected by the caller. */
export function createTimeoutFetch(
  baseFetch: typeof fetch,
  timeoutMs: number,
  shouldTimeout: TimeoutPredicate,
): typeof fetch {
  return async (input, init) => {
    if (!shouldTimeout(input)) return baseFetch(input, init);

    const requestSignal = typeof Request !== "undefined" && input instanceof Request
      ? input.signal
      : undefined;

    const parentSignals: AbortSignal[] = [];
    if (init?.signal) parentSignals.push(init.signal);
    if (requestSignal && requestSignal !== init?.signal) parentSignals.push(requestSignal);

    const controller = new AbortController();

    const alreadyAborted = parentSignals.find((sig) => sig.aborted);
    if (alreadyAborted) {
      controller.abort(alreadyAborted.reason);
      return baseFetch(input, { ...init, signal: controller.signal });
    }

    const abortFromCaller = (event: Event) => {
      const target = event.target as AbortSignal | null;
      controller.abort(target?.reason);
    };

    for (const sig of parentSignals) {
      sig.addEventListener("abort", abortFromCaller, { once: true });
    }

    const timeoutId = setTimeout(() => {
      controller.abort(createTimeoutError());
    }, timeoutMs);
    if (typeof timeoutId === "object" && typeof timeoutId.unref === "function") {
      timeoutId.unref();
    }

    try {
      return await baseFetch(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeoutId);
      for (const sig of parentSignals) {
        sig.removeEventListener("abort", abortFromCaller);
      }
    }
  };
}
