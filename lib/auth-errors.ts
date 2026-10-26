type AuthErrorDetails = {
  code?: unknown;
  error_code?: unknown;
  error?: unknown;
  message?: unknown;
  msg?: unknown;
  error_description?: unknown;
  name?: unknown;
  status?: unknown;
  statusCode?: unknown;
  cause?: unknown;
};

function extractDiagnostic(error: AuthErrorDetails | null): string {
  if (!error) return "";
  const parts: string[] = [];
  if (typeof error.code === "string") parts.push(error.code);
  if (typeof error.error_code === "string") parts.push(error.error_code);
  if (typeof error.error === "string") parts.push(error.error);
  if (typeof error.name === "string") parts.push(error.name);
  if (typeof error.message === "string") parts.push(error.message);
  if (typeof error.msg === "string") parts.push(error.msg);
  if (typeof error.error_description === "string") parts.push(error.error_description);
  if (error.cause && typeof error.cause === "object") {
    parts.push(extractDiagnostic(error.cause as AuthErrorDetails));
  }
  return parts.join(" ").toLowerCase();
}

function extractCode(error: AuthErrorDetails | null): string {
  if (!error) return "";
  if (typeof error.code === "string") return error.code.toLowerCase();
  if (typeof error.error_code === "string") return error.error_code.toLowerCase();
  if (typeof error.error === "string") return error.error.toLowerCase();
  return "";
}

export function isAccountAlreadyRegisteredError(cause: unknown) {
  const error = cause && typeof cause === "object" ? cause as AuthErrorDetails : null;
  const code = extractCode(error);
  const diagnostic = extractDiagnostic(error);
  return code === "user_already_exists"
    || diagnostic.includes("user already registered")
    || diagnostic.includes("user_already_exists");
}

/** Translate Auth errors without exposing provider diagnostics or treating outages as bad credentials. */
export function authErrorMessage(cause: unknown, fallback = "Não foi possível concluir esta ação. Tente novamente.") {
  const error = cause && typeof cause === "object" ? cause as AuthErrorDetails : null;
  const code = extractCode(error);
  const diagnostic = extractDiagnostic(error);
  const statusValue = error?.status ?? error?.statusCode;
  const status = typeof statusValue === "number" ? statusValue : Number(statusValue);

  if (
    code === "invalid_credentials"
    || code === "email_not_confirmed"
    || diagnostic.includes("invalid login credentials")
    || diagnostic.includes("email not confirmed")
  ) {
    return "Não foi possível entrar. Confira o e-mail e a senha; se necessário, confirme o e-mail ou use “Esqueci minha senha”.";
  }
  if (
    code.includes("rate_limit")
    || diagnostic.includes("too many requests")
    || diagnostic.includes("rate limit")
    || status === 429
  ) {
    return "Houve muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.";
  }
  if (code === "weak_password" || diagnostic.includes("password should be at least")) {
    return "Escolha uma senha mais forte, com pelo menos 6 caracteres.";
  }
  if (code === "email_address_invalid" || diagnostic.includes("invalid email")) {
    return "Confira o endereço de e-mail informado.";
  }
  if (
    code === "otp_expired"
    || code === "flow_state_expired"
    || diagnostic.includes("token has expired")
    || diagnostic.includes("flow state not found")
  ) {
    return "Este link de acesso expirou ou já foi usado. Solicite um novo e tente novamente.";
  }

  const networkFailure = /failed to fetch|fetch failed|networkerror|network request failed|load failed|timed? ?out|timeout|aborted|aborterror|econnrefused|enotfound|econnreset|etimedout|enetunreach|und_err/.test(diagnostic);
  if (networkFailure || (Number.isFinite(status) && (status === 0 || status >= 500))) {
    return "O serviço de acesso está temporariamente indisponível. Sua senha não foi validada; seus dados foram mantidos. Tente novamente em alguns instantes.";
  }

  return fallback;
}
