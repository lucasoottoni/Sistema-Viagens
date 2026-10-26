"use client";

import { useState, type FormEvent } from "react";
import { BrandMark } from "@/components/brand-mark";
import { authErrorMessage, isAccountAlreadyRegisteredError } from "@/lib/auth-errors";
import { supabase } from "@/lib/supabase";

const signupPendingMessage = "Se for necessário confirmar a conta, enviaremos as instruções para este e-mail. Se você já tiver uma conta, tente entrar ou use “Esqueci minha senha”.";
const resendConfirmationMessage = "Se sua conta precisar de confirmação, verifique a caixa de entrada e o spam. Caso não receba a mensagem, tente novamente mais tarde ou use “Esqueci minha senha”.";

export function AuthScreen() {
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"error" | "success" | "info">("info");
  const [pendingEmail, setPendingEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    const submittedEmail = String(form.get("email") || "").trim();
    const submittedPassword = String(form.get("password") || "");
    const submittedFullName = String(form.get("fullName") || "").trim();

    try {
      if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(submittedEmail, {
          redirectTo: `${window.location.origin}/?recovery=1`,
        });
        if (error) throw error;
        setMessageTone("success");
        setMessage("Se existir uma conta com este e-mail, você receberá um link para definir uma nova senha.");
        return;
      }

      const result = mode === "login"
        ? await supabase.auth.signInWithPassword({ email: submittedEmail, password: submittedPassword })
        : await supabase.auth.signUp({
            email: submittedEmail,
            password: submittedPassword,
            options: {
              data: { full_name: submittedFullName },
              emailRedirectTo: window.location.origin,
            },
          });

      if (result.error) throw result.error;
      if (mode === "signup" && !result.data.session) {
        setPendingEmail(submittedEmail);
        setMessageTone("info");
        setMessage(signupPendingMessage);
      }
    } catch (error) {
      if (mode === "signup" && isAccountAlreadyRegisteredError(error)) {
        setPendingEmail(submittedEmail);
        setMessageTone("info");
        setMessage(signupPendingMessage);
        return;
      }
      setMessageTone("error");
      setMessage(authErrorMessage(error, mode === "signup"
        ? "Não foi possível concluir o cadastro. Se sua conta já existe, tente entrar ou use “Esqueci minha senha”. Caso contrário, tente novamente."
        : "Não foi possível concluir a solicitação. Tente novamente."));
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: pendingEmail,
        options: { emailRedirectTo: window.location.origin },
      });
      if (error) throw error;
      setMessageTone("success");
      setMessageTone("info");
      setMessage(resendConfirmationMessage);
    } catch (error) {
      if (isAccountAlreadyRegisteredError(error)) {
        setMessageTone("info");
        setMessage(resendConfirmationMessage);
        return;
      }
      setMessageTone("error");
      setMessage(authErrorMessage(error, "Não foi possível reenviar o e-mail de confirmação."));
    } finally {
      setBusy(false);
    }
  }

  async function signInWithGoogle() {
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
    } catch (error) {
      setMessageTone("error");
      setMessage(authErrorMessage(error, "Não foi possível iniciar o acesso com Google."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-visual">
        <div className="auth-brand"><BrandMark /><span>Partiu</span></div>
        <div className="auth-visual-copy">
          <p className="eyebrow">CADA VIAGEM, BEM CUIDADA</p>
          <h1>O mundo chama.<br />A gente organiza.</h1>
          <p>Reúna reservas, custos, comprovantes e pessoas em um só roteiro.</p>
        </div>
        <div className="auth-route" aria-hidden="true"><span /><i /><b /></div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <p className="eyebrow">{mode === "login" ? "BEM-VINDO DE VOLTA" : mode === "signup" ? "SUA PRÓXIMA ROTA" : "RECUPERE SEU ACESSO"}</p>
          <h2>{mode === "login" ? "Entre na sua conta" : mode === "signup" ? "Crie sua conta" : "Defina uma nova senha"}</h2>
          <p className="auth-subtitle">
            {mode === "login"
              ? "Seus planos de viagem estão esperando."
              : mode === "signup"
                ? "Comece gratuitamente e convide quem viaja com você."
                : "Enviaremos um link seguro para o seu e-mail."}
          </p>
          {mode !== "forgot" && (
            <>
              <button className="google-button" onClick={signInWithGoogle} disabled={busy}>
                <span className="google-g">G</span> Continuar com Google
              </button>
              <div className="auth-divider"><span>ou use seu e-mail</span></div>
            </>
          )}
          <form onSubmit={submit}>
            {mode === "signup" && <label>Seu nome<input name="fullName" autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required /></label>}
            <label>E-mail<input name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            {mode !== "forgot" && (
              <label>Senha<input name="password" type="password" minLength={6} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
            )}
            {message && <p role={messageTone === "error" ? "alert" : "status"} className={`auth-message ${messageTone}`}>{message}</p>}
            <button className="primary-button auth-submit" disabled={busy}>
              {busy ? "Só um instante…" : mode === "login" ? "Entrar" : mode === "signup" ? "Criar conta" : "Enviar link de recuperação"}
            </button>
          </form>
          {pendingEmail && mode === "signup" && (
            <button className="auth-link" onClick={resendConfirmation} disabled={busy}>Reenviar e-mail de confirmação</button>
          )}
          {mode === "login" && (
            <>
              <button className="auth-link" onClick={() => { setMode("forgot"); setMessage(""); }} disabled={busy}>Esqueci minha senha</button>
              <button className="auth-switch" onClick={() => { setMode("signup"); setMessage(""); setPendingEmail(""); }} disabled={busy}>
                Ainda não tem conta? Cadastre-se
              </button>
            </>
          )}
          {mode !== "login" && (
            <button className="auth-switch" onClick={() => { setMode("login"); setMessage(""); setPendingEmail(""); }} disabled={busy}>
              Já tem conta? Entrar
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

export function PasswordRecoveryScreen({ onComplete }: { onComplete: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const form = new FormData(event.currentTarget);
      const password = String(form.get("password") || "");
      const confirmation = String(form.get("passwordConfirmation") || "");

      if (password !== confirmation) {
        setMessage("As senhas não coincidem.");
        return;
      }

      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      window.history.replaceState({}, document.title, window.location.pathname);
      onComplete();
    } catch (error) {
      setMessage(authErrorMessage(error, "Não foi possível atualizar a senha."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-visual">
        <div className="auth-brand"><BrandMark /><span>Partiu</span></div>
        <div className="auth-visual-copy">
          <p className="eyebrow">ACESSO SEGURO</p>
          <h1>Uma nova senha.<br />A mesma próxima rota.</h1>
          <p>Escolha uma senha forte para continuar planejando suas viagens.</p>
        </div>
        <div className="auth-route" aria-hidden="true"><span /><i /><b /></div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <p className="eyebrow">RECUPERE SEU ACESSO</p>
          <h2>Crie uma nova senha</h2>
          <p className="auth-subtitle">Use pelo menos 6 caracteres.</p>
          <form onSubmit={updatePassword}>
            <label>Nova senha<input name="password" type="password" minLength={6} autoComplete="new-password" required /></label>
            <label>Confirme a nova senha<input name="passwordConfirmation" type="password" minLength={6} autoComplete="new-password" required /></label>
            {message && <p className="auth-message error" role="alert">{message}</p>}
            <button className="primary-button auth-submit" disabled={busy}>
              {busy ? "Salvando…" : "Salvar nova senha"}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
