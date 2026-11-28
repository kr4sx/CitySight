// Persist only small user inputs and saved reports. Provider datasets and calculated map cells stay off disk.
export const WORKSPACE_PREFIX = "citysight.workspace.v2.";
export const LEGACY_KEY = "binsight.session.v1";
const pending = new Map<string, unknown>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
type SaveStatus = "idle" | "restored" | "pending" | "saved" | "unavailable";
let status: SaveStatus = "idle";
let resetting = false;

function publish(next: SaveStatus) {
  if (status !== next) {
    status = next;
    listeners.forEach((listener) => listener());
  }
}
export function subscribeStorage(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const storageStatus = () => status;
export const serverStorageStatus = (): SaveStatus => "idle";

export function readPreference(key: string): unknown {
  if (pending.has(key)) return pending.get(key);
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(WORKSPACE_PREFIX + key);
    if (!raw) return undefined;
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
export function markRestored() { publish("restored"); }

export function flushWorkspace(): boolean {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (!pending.size || resetting) return true;
  try {
    for (const [key, value] of pending) {
      localStorage.setItem(WORKSPACE_PREFIX + key, JSON.stringify(value));
      pending.delete(key);
      if (key === "workspace") {
        // Remove the old mode selection only after its compatible saved reports are durable.
        try { sessionStorage.removeItem(LEGACY_KEY); } catch { /* Session storage may be disabled independently. */ }
      }
    }
    publish("saved");
    return true;
  } catch {
    publish("unavailable");
    return false;
  }
}
export function writePreference(key: string, value: unknown) {
  if (resetting || typeof window === "undefined") return;
  pending.set(key, value);
  publish("pending");
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(flushWorkspace, 250);
}
// Flush on background, navigation, and close. Warn only if a real edit could not be saved.
export function connectStorage() {
  const hidden = () => { if (document.visibilityState === "hidden") flushWorkspace(); };
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!flushWorkspace()) { event.preventDefault(); event.returnValue = ""; }
  };
  window.addEventListener("beforeunload", beforeUnload);
  window.addEventListener("pagehide", flushWorkspace);
  document.addEventListener("visibilitychange", hidden);
  return () => {
    window.removeEventListener("beforeunload", beforeUnload);
    window.removeEventListener("pagehide", flushWorkspace);
    document.removeEventListener("visibilitychange", hidden);
    flushWorkspace();
  };
}
export function clearWorkspace(): boolean {
  try {
    resetting = true;
    if (timer !== null) clearTimeout(timer);
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(WORKSPACE_PREFIX) || key === "citysight.theme.v2") localStorage.removeItem(key);
    }
    sessionStorage.removeItem(LEGACY_KEY);
    pending.clear();
    return true;
  } catch {
    resetting = false;
    publish("unavailable");
    return false;
  }
}
