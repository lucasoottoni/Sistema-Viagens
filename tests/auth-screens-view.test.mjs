import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

function transpileTsx(code) {
  return ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
}

async function loadAuthScreensModule() {
  const filePath = path.resolve("./features/auth/screens.tsx");
  const code = await readFile(filePath, "utf8");
  const js = transpileTsx(code);

  const moduleObj = { exports: {} };
  const fn = new Function("React", "require", "exports", "module", js);
  fn(
    React,
    (id) => {
      if (id === "react") return React;
      if (id === "@/components/brand-mark") {
        return {
          BrandMark: () =>
            React.createElement("div", { className: "brand-mark", "aria-hidden": "true" }, React.createElement("span")),
        };
      }
      if (id === "@/lib/auth-errors") {
        return {
          authErrorMessage: (err, fallback) => (err instanceof Error ? err.message : fallback),
        };
      }
      if (id === "@/lib/supabase") {
        // Safe inert stub for Supabase client: SSR never invokes auth operations
        return {
          supabase: {
            auth: {
              async signInWithPassword() { throw new Error("Stub: network/auth not invoked in SSR"); },
              async signUp() { throw new Error("Stub: network/auth not invoked in SSR"); },
              async signInWithOAuth() { throw new Error("Stub: network/auth not invoked in SSR"); },
              async resetPasswordForEmail() { throw new Error("Stub: network/auth not invoked in SSR"); },
              async resend() { throw new Error("Stub: network/auth not invoked in SSR"); },
              async updateUser() { throw new Error("Stub: network/auth not invoked in SSR"); },
            },
          },
        };
      }
      throw new Error(`Unknown require in auth screens loader: ${id}`);
    },
    moduleObj.exports,
    moduleObj,
  );

  return { mod: moduleObj.exports, source: code };
}

const { mod, source } = await loadAuthScreensModule();

test("exports AuthScreen and PasswordRecoveryScreen with 'use client' directive", () => {
  assert.equal(typeof mod.AuthScreen, "function");
  assert.equal(typeof mod.PasswordRecoveryScreen, "function");
  assert.match(source, /^"use client";/);
  assert.match(source, /export function AuthScreen\(/);
  assert.match(source, /export function PasswordRecoveryScreen\(/);
});

test("initial AuthScreen renders accessible structure, branding, visual copy, and main layout in SSR", () => {
  const html = renderToStaticMarkup(React.createElement(mod.AuthScreen));

  // Main landmark
  assert.match(html, /^<main class="auth-page">/);

  // Visual side section with branding and value proposition
  assert.match(html, /<section class="auth-visual">/);
  assert.match(html, /<div class="auth-brand"><div class="brand-mark" aria-hidden="true"><span><\/span><\/div><span>Partiu<\/span><\/div>/);
  assert.match(html, /<p class="eyebrow">CADA VIAGEM, BEM CUIDADA<\/p>/);
  assert.match(html, /<h1>O mundo chama\.<br\/>A gente organiza\.<\/h1>/);
  assert.match(html, /<p>Reúna reservas, custos, comprovantes e pessoas em um só roteiro\.<\/p>/);
  assert.match(html, /<div class="auth-route" aria-hidden="true"><span><\/span><i><\/i><b><\/b><\/div>/);

  // Form panel side section
  assert.match(html, /<section class="auth-panel">/);
  assert.match(html, /<div class="auth-card">/);
});

test("initial AuthScreen renders login form, input attributes, and accessible controls in SSR", () => {
  const html = renderToStaticMarkup(React.createElement(mod.AuthScreen));

  // Card header for default login mode
  assert.match(html, /<p class="eyebrow">BEM-VINDO DE VOLTA<\/p>/);
  assert.match(html, /<h2>Entre na sua conta<\/h2>/);
  assert.match(html, /<p class="auth-subtitle">Seus planos de viagem estão esperando\.<\/p>/);

  // Google OAuth button (initial idle state is not disabled)
  assert.match(
    html,
    /<button class="google-button"[^>]*><span class="google-g">G<\/span> Continuar com Google<\/button>/,
  );
  assert.doesNotMatch(html, /class="google-button"[^>]*disabled/);

  // Divider
  assert.match(html, /<div class="auth-divider"><span>ou use seu e-mail<\/span><\/div>/);

  // Email input and attributes
  const emailInput = html.match(/<label>E-mail(<input[^>]+>)<\/label>/)?.[1] || "";
  assert.ok(emailInput, "Email input tag must be rendered inside label");
  assert.match(emailInput, /\btype="email"/);
  assert.match(emailInput, /\bname="email"/);
  assert.match(emailInput, /\bautoComplete="email"/i);
  assert.match(emailInput, /\brequired/);

  // Password input and attributes
  const passwordInput = html.match(/<label>Senha(<input[^>]+>)<\/label>/)?.[1] || "";
  assert.ok(passwordInput, "Password input tag must be rendered inside label");
  assert.match(passwordInput, /\btype="password"/);
  assert.match(passwordInput, /\bname="password"/);
  assert.match(passwordInput, /\bminLength="6"/i);
  assert.match(passwordInput, /\bautoComplete="current-password"/i);
  assert.match(passwordInput, /\brequired/);

  // Full name input is absent in initial login mode (only rendered in signup mode)
  assert.doesNotMatch(html, /name="fullName"/);

  // Submit button
  assert.match(html, /<button class="primary-button auth-submit">Entrar<\/button>/);
  assert.doesNotMatch(html, /class="primary-button auth-submit"[^>]*disabled/);
});

test("initial AuthScreen renders navigation controls for password recovery and account creation in SSR", () => {
  const html = renderToStaticMarkup(React.createElement(mod.AuthScreen));

  // Forgot password link button
  assert.match(html, /<button class="auth-link">Esqueci minha senha<\/button>/);
  assert.doesNotMatch(html, /class="auth-link"[^>]*disabled/);

  // Switch to signup button
  assert.match(html, /<button class="auth-switch">Ainda não tem conta\? Cadastre-se<\/button>/);
  assert.doesNotMatch(html, /class="auth-switch"[^>]*disabled/);

  // Non-login mode buttons must NOT be rendered in initial login SSR
  assert.doesNotMatch(html, /Já tem conta\? Entrar/);
  assert.doesNotMatch(html, /Reenviar e-mail de confirmação/);
});

test("initial PasswordRecoveryScreen renders accessible headings, password input fields, and submit button in SSR", () => {
  const html = renderToStaticMarkup(
    React.createElement(mod.PasswordRecoveryScreen, { onComplete: () => {} }),
  );

  // Layout structure and visual section
  assert.match(html, /^<main class="auth-page">/);
  assert.match(html, /<p class="eyebrow">ACESSO SEGURO<\/p>/);
  assert.match(html, /<h1>Uma nova senha\.<br\/>A mesma próxima rota\.<\/h1>/);
  assert.match(html, /<p>Escolha uma senha forte para continuar planejando suas viagens\.<\/p>/);

  // Card header
  assert.match(html, /<p class="eyebrow">RECUPERE SEU ACESSO<\/p>/);
  assert.match(html, /<h2>Crie uma nova senha<\/h2>/);
  assert.match(html, /<p class="auth-subtitle">Use pelo menos 6 caracteres\.<\/p>/);

  // New password input
  const newPasswordInput = html.match(/<label>Nova senha(<input[^>]+>)<\/label>/)?.[1] || "";
  assert.ok(newPasswordInput, "New password input must be rendered inside label");
  assert.match(newPasswordInput, /\btype="password"/);
  assert.match(newPasswordInput, /\bname="password"/);
  assert.match(newPasswordInput, /\bminLength="6"/i);
  assert.match(newPasswordInput, /\bautoComplete="new-password"/i);
  assert.match(newPasswordInput, /\brequired/);

  // Password confirmation input
  const confirmInput = html.match(/<label>Confirme a nova senha(<input[^>]+>)<\/label>/)?.[1] || "";
  assert.ok(confirmInput, "Password confirmation input must be rendered inside label");
  assert.match(confirmInput, /\btype="password"/);
  assert.match(confirmInput, /\bname="passwordConfirmation"/);
  assert.match(confirmInput, /\bminLength="6"/i);
  assert.match(confirmInput, /\bautoComplete="new-password"/i);
  assert.match(confirmInput, /\brequired/);

  // Submit button
  assert.match(html, /<button class="primary-button auth-submit">Salvar nova senha<\/button>/);
  assert.doesNotMatch(html, /class="primary-button auth-submit"[^>]*disabled/);
});

test("initial state of both screens has no error messages or active alerts in SSR", () => {
  const authHtml = renderToStaticMarkup(React.createElement(mod.AuthScreen));
  assert.doesNotMatch(authHtml, /auth-message/);
  assert.doesNotMatch(authHtml, /role="alert"/);
  assert.doesNotMatch(authHtml, /role="status"/);

  const recoveryHtml = renderToStaticMarkup(
    React.createElement(mod.PasswordRecoveryScreen, { onComplete: () => {} }),
  );
  assert.doesNotMatch(recoveryHtml, /auth-message/);
  assert.doesNotMatch(recoveryHtml, /role="alert"/);
});

test("signup feedback does not disclose whether an email already has an account", () => {
  assert.doesNotMatch(source, /identities\.length\s*===\s*0/);
  assert.doesNotMatch(source, /Este e-mail já possui uma conta/);
  assert.match(source, /if \(mode === "signup" && !result\.data\.session\) \{\s*setPendingEmail\(submittedEmail\)/);
  assert.match(source, /isAccountAlreadyRegisteredError\(error\)/);
  assert.match(source, /setMessage\(signupPendingMessage\)/);
  assert.match(source, /setMessage\(resendConfirmationMessage\)/);
  assert.doesNotMatch(source, /E-mail de confirmação reenviado/);
});

test("SSR scope limitation: dynamic mode switches, form submission, OAuth flow, and callbacks require browser runtime", () => {
  // SSR validates declarative initial markup.
  // Interactive behaviors (mode switching between login/signup/forgot, OAuth redirects, form submit handling)
  // are client-side handlers wired to browser state and Supabase auth methods.
  assert.match(source, /supabase\.auth\.signInWithPassword/);
  assert.match(source, /supabase\.auth\.signUp/);
  assert.match(source, /supabase\.auth\.signInWithOAuth/);
  assert.match(source, /supabase\.auth\.resetPasswordForEmail/);
  assert.match(source, /supabase\.auth\.resend/);
  assert.match(source, /supabase\.auth\.updateUser/);
});
