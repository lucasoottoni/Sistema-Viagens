import type { Session } from "@supabase/supabase-js";
import type { supabase } from "@/lib/supabase";

type AuthClient = Pick<typeof supabase, "auth">;

export type AuthSessionHandlers = {
  onSession: (session: Session | null) => void;
  onTokenRefresh: (session: Session | null) => void;
  onPasswordRecovery: () => void;
  onBootstrapError: (error: unknown) => void;
};

export function startAuthSession(client: AuthClient, handlers: AuthSessionHandlers) {
  let active = true;
  let sessionEventObserved = false;

  const { data } = client.auth.onAuthStateChange((event, nextSession) => {
    if (!active) return;
    sessionEventObserved = true;

    // Supabase owns OAuth/recovery URL parsing. INITIAL_SESSION is the first
    // authoritative result; a later getSession response must not overwrite it.
    // Defer handler execution outside the onAuthStateChange callback to prevent
    // deadlock when handlers initiate asynchronous Supabase queries.
    setTimeout(() => {
      if (!active) return;
      if (event === "INITIAL_SESSION") {
        handlers.onSession(nextSession);
        return;
      }
      if (event === "PASSWORD_RECOVERY") handlers.onPasswordRecovery();
      if (event === "TOKEN_REFRESHED") {
        handlers.onTokenRefresh(nextSession);
        return;
      }
      handlers.onSession(nextSession);
    }, 0);
  });

  void Promise.resolve()
    .then(() => client.auth.getSession())
    .then(({ data: sessionData, error }) => {
      if (error) throw error;
      if (active && !sessionEventObserved) handlers.onSession(sessionData.session);
    })
    .catch((error: unknown) => {
      // Even an INITIAL_SESSION event with no user is authoritative. Do not
      // replace that state with an error from the redundant bootstrap request.
      if (active && !sessionEventObserved) handlers.onBootstrapError(error);
    });

  return () => {
    active = false;
    data.subscription.unsubscribe();
  };
}
