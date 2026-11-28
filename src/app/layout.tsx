import "@fontsource-variable/inter";
import "maplibre-gl/dist/maplibre-gl.css";
import "../styles/globals.css";
import type { ReactNode } from "react";
import Script from "next/script";
import type { Metadata, Viewport } from "next";
import { AppStateProvider } from "@/components/state/AppState";
import { AppShell } from "@/components/shell/AppShell";

import { assistantEnabled } from "@/lib/assistant/flag.server";
import { AssistantFeatureProvider } from "@/components/assistant/Enabled";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000"),
  title: { default: "CitySight", template: "%s · CitySight" },
  description: "Spatial intelligence for public infrastructure. Explore mapped public bins, modelled demand and placement scenarios.",
  icons: { icon: "/brand/citysight-favicon.svg", apple: "/brand/citysight-app-icon.png" },
  openGraph: { title: "CitySight", description: "Spatial intelligence for public infrastructure", images: ["/brand/citysight-share.png"] },
};
export const viewport: Viewport = { themeColor: "#0F4D3C", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Script id="citysight-theme" strategy="beforeInteractive">{`
          try {
            var preference = localStorage.getItem("citysight.theme.v2");
            document.documentElement.dataset.theme = preference === "dark" || preference === "light"
              ? preference : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
          } catch {}
        `}</Script>
        <AppStateProvider>
          <AssistantFeatureProvider enabled={assistantEnabled()}><AppShell>{children}</AppShell></AssistantFeatureProvider>
        </AppStateProvider>
      </body>
    </html>
  );
}
