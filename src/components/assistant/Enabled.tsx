"use client";
import { createContext, useContext } from "react";

export const AssistantEnabled = createContext(false);
export const useAssistantEnabled = () => useContext(AssistantEnabled);
