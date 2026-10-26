"use client";

import { Component, type ReactNode } from "react";

type AppErrorBoundaryProps = { children: ReactNode };
type AppErrorBoundaryState = { hasError: boolean };

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main className="app-error-fallback" role="alert">
        <p className="eyebrow">A ROTA ENCONTROU UM DESVIO</p>
        <h1>Não foi possível exibir esta tela.</h1>
        <p>Os seus dados não foram alterados. Tente recarregar a aplicação.</p>
        <button
          type="button"
          className="primary-button"
          onClick={() => window.location.reload()}
        >
          Recarregar aplicação
        </button>
      </main>
    );
  }
}
