import "@fontsource-variable/inter";
import "@fontsource-variable/newsreader";
import "maplibre-gl/dist/maplibre-gl.css";
import "../styles/globals.css";
import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { AppStateProvider } from "@/components/state/AppState";
import { AppShell } from "@/components/shell/AppShell";

export const metadata: Metadata = {
  title: { default: "CitySight", template: "%s · CitySight" },
  description: "Municipal public-bin planning for the Siam–Chula pilot area: observed complaints, mapped activity, modelled demand and coverage.",
  icons: { icon: "/favicon.svg" },
};
export const viewport: Viewport = { themeColor: "#123A32", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppStateProvider>
          <AppShell>{children}</AppShell>
        </AppStateProvider>
      </body>
    </html>
  );
}
