"use client";

import { createContext, useContext } from "react";
import { type Lang, ui } from "@/lib/i18n";

/** Язык интерфейса: его выбирают в боте, сюда он приходит с сервера. */
export const LangContext = createContext<Lang>("ru");

export function useT() {
  const lang = useContext(LangContext);
  return { lang, T: ui(lang) };
}
