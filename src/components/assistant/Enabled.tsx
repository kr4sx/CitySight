"use client";
import { createContext, useContext, type ReactNode } from "react";

const AssistantEnabled = createContext(false);
export const useAssistantEnabled = () => useContext(AssistantEnabled);

export function AssistantFeatureProvider({enabled,children}:{enabled:boolean;children:ReactNode}) {
  return <AssistantEnabled.Provider value={enabled}>{children}</AssistantEnabled.Provider>;
}
