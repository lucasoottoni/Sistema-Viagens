import { createClient } from "@supabase/supabase-js";
import { createTimeoutFetch } from "@/lib/fetch-timeout";
import { createSupabaseReadOnlyFetch } from "@/lib/supabase-read-only";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("As variáveis públicas do Supabase não foram configuradas.");
}

const normalizedSupabaseUrl = supabaseUrl.replace(/\/+$/, "");
const configuredSupabaseHost = new URL(normalizedSupabaseUrl).hostname;
const isHostedSupabase = configuredSupabaseHost.endsWith(".supabase.co");
const isLoopbackHostname = (hostname: string) => (
  hostname === "localhost"
  || hostname === "127.0.0.1"
  || hostname === "::1"
  || hostname === "[::1]"
  || hostname.endsWith(".localhost")
);
const isLocalExecution = process.env.NODE_ENV === "development"
  || (typeof window !== "undefined" && isLoopbackHostname(window.location.hostname));
export const supabaseReadOnlyMode = isLocalExecution
  && isHostedSupabase
  && process.env.NEXT_PUBLIC_SUPABASE_READ_ONLY !== "false";
const guardedSupabaseFetch = createSupabaseReadOnlyFetch(fetch, normalizedSupabaseUrl, supabaseReadOnlyMode);
const isAuthRequest = (input: RequestInfo | URL) => {
  const requestUrl = input instanceof URL
    ? input.toString()
    : typeof input === "string"
      ? input
      : input.url;
  return requestUrl.startsWith(`${normalizedSupabaseUrl}/auth/v1/`);
};

// Auth must fail quickly enough to show the recovery state. Data and Storage
// requests get a longer, but still finite, deadline so a lost network cannot
// leave a form or refresh spinner running forever. Upload retries remain
// explicit and idempotent in their feature mutation modules.
const dataTimeoutFetch = createTimeoutFetch(guardedSupabaseFetch, 45_000, (input) => !isAuthRequest(input));
const authTimeoutFetch = createTimeoutFetch(dataTimeoutFetch, 20_000, isAuthRequest);

export const supabase = createClient(supabaseUrl, supabaseKey, {
  global: { fetch: authTimeoutFetch },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
