"use client";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

export const THEME_KEY = "citysight.theme.v2";
export const THEME_CHANGED = "citysight-theme-change";
export type Theme = "light" | "dark";

function preferredTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* Private browsing can disable storage. */ }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      const next = preferredTheme();
      document.documentElement.dataset.theme = next;
      setTheme(next);
    };
    const changed = () => setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    window.addEventListener(THEME_CHANGED, changed);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener(THEME_CHANGED, changed);
    };
  }, []);
  return theme;
}

export function applyTheme(theme: Theme) {
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* Apply the setting for this visit. */ }
  document.documentElement.dataset.theme = theme;
  window.dispatchEvent(new Event(THEME_CHANGED));
}

export function ThemeToggle() {
  const current = useTheme();
  const dark = current === "dark";
  function toggle() {
    applyTheme(dark ? "light" : "dark");
  }
  return <button type="button" className="cs-theme-toggle" aria-label="Dark theme" title={dark ? "Use light theme" : "Use dark theme"} aria-pressed={dark} onClick={toggle}>{dark ? <Moon size={17} /> : <Sun size={17} />}</button>;
}
