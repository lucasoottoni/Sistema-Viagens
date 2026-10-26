type RequestTarget = RequestInfo | URL;

function requestUrl(input: RequestTarget) {
  if (input instanceof URL) return input.href;
  if (typeof input === "string") return input;
  return input.url;
}

function requestMethod(input: RequestTarget, init?: RequestInit) {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== "undefined" && input instanceof Request) return input.method.toUpperCase();
  return "GET";
}

function isReadOnlySafeRequest(pathname: string, method: string) {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;

  // These Auth operations establish or end the local viewer's session; they do
  // not change trip, booking, itinerary, shopping, or attachment data.
  if (method === "POST" && (pathname === "/auth/v1/token" || pathname === "/auth/v1/logout")) return true;

  // Supabase issues temporary URLs with POST, but this endpoint only signs an
  // existing object; Storage upload/delete endpoints remain blocked.
  return method === "POST" && pathname.startsWith("/storage/v1/object/sign/");
}

/** Blocks Supabase mutations while a local UI reads from a hosted project. */
export function createSupabaseReadOnlyFetch(
  baseFetch: typeof fetch,
  supabaseUrl: string,
  enabled: boolean,
): typeof fetch {
  if (!enabled) return baseFetch;

  const supabaseOrigin = new URL(supabaseUrl).origin;
  return async (input, init) => {
    const url = new URL(requestUrl(input), supabaseUrl);
    const method = requestMethod(input, init);

    if (url.origin !== supabaseOrigin || isReadOnlySafeRequest(url.pathname, method)) {
      return baseFetch(input, init);
    }

    return new Response(JSON.stringify({
      code: "LOCAL_READ_ONLY",
      message: "Esta execução local está em modo somente leitura; gravações no Supabase estão bloqueadas.",
    }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  };
}
