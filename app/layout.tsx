import type { Metadata } from "next";
import "./globals.css";
import { AppErrorBoundary } from "@/components/app-error-boundary";

function configuredMetadataBase() {
  const configuredHost =
    process.env.NEXT_PUBLIC_SITE_URL
    || process.env.VERCEL_PROJECT_PRODUCTION_URL
    || process.env.VERCEL_URL;
  const candidate = configuredHost
    ? (/^https?:\/\//i.test(configuredHost) ? configuredHost : `https://${configuredHost}`)
    : "http://localhost:3000";

  try {
    const url = new URL(candidate);
    if (url.protocol === "http:" || url.protocol === "https:") return url;
  } catch {
    // Fall through to a safe development origin when an environment value is invalid.
  }
  return new URL("http://localhost:3000");
}

export const metadata: Metadata = {
  metadataBase: configuredMetadataBase(),
  title: "Partiu — Viagens claras. Custos sob controle.",
  description:
    "Organize viagens, reservas, custos, milhas, comprovantes e companheiros em um só lugar.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
  openGraph: {
    title: "Partiu",
    description: "Viagens claras. Custos sob controle.",
    images: [
      {
        url: "/og.png",
        width: 1672,
        height: 943,
        alt: "Partiu — viagens claras e custos sob controle",
      },
    ],
    locale: "pt_BR",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Partiu",
    description: "Viagens claras. Custos sob controle.",
    images: ["/og.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body><AppErrorBoundary>{children}</AppErrorBoundary></body>
    </html>
  );
}
