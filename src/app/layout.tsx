import "../styles/globals.css";
import type { ReactNode } from "react";
export const metadata = { title: "CitySight", description: "Municipal waste infrastructure planning" };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
