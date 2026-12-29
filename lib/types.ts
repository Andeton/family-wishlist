export const THEMES = ["cork", "cutout", "galaxy", "aurora", "arcade", "cute"] as const;
export type Theme = (typeof THEMES)[number];
/** Цвет панели каждой темы: им красится полоса браузера над страницей. Совпадает с --panel в globals.css. */
export const THEME_BAR: Record<Theme, string> = { cork: "#1d1915", cutout: "#f5f0e4", galaxy: "#0c1122", aurora: "#111a2f", arcade: "#140b25", cute: "#fff7fa" };
export const asTheme = (v: unknown): Theme => (THEMES as readonly unknown[]).includes(v) ? (v as Theme) : "cork";

export type Member = {
  id: string;
  theme: Theme;
  lang: Lang;
  name: string;
  role: "admin" | "adult" | "child";
  color: string;
  birthday: string | null;
  /** Сохранённые оттенки для карточек; приходит только для самого зрителя. */
  palette?: string[];
};

/** Базовая палитра карточек. */
export const CARD_COLORS = ["#e98b6f", "#f2b861", "#f4dd6b", "#9fd47f", "#6fcfc0", "#7fb4ee", "#a995f0", "#e58fc8", "#f5a3b5", "#c9b8a4"];
export const isHex = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/.test(c);

export type WishKind = "thing" | "experience" | "goal";

import type { Lang } from "./i18n";

export type Layout = "wide" | "narrow";
/** Место карточки на доске в долях её ширины; t: когда её трогали. */
export type Place = { x: number; y: number; w: number; t: number };

export type Wish = {
  id: string;
  board: Partial<Record<Layout, Place>>;
  /** Свой цвет карточки; null: цвет владельца. */
  color: string | null;
  ownerId: string | null; // null: общее желание семьи
  kind: WishKind;
  title: string;
  description: string | null;
  url: string | null;
  site: string | null;
  image: string | null;
  price: number | null;
  priority: number;
  due: string | null; // ГГГГ-ММ-ДД
  added: string;
  done: boolean;
  goal: { current: number; target: number; unit: string } | null;
  isMine: boolean;
  /** Сюрприз для зрителя: поля ниже скрыты базой и приходят как null. */
  secret: boolean;
  reserved: boolean | null;
  reservedBy: string | null;
  reservedGuest: string | null;
  pool: number | null;
  contributions: { memberId: string; amount: number }[] | null;
  comments: { id: string; authorId: string; body: string }[] | null;
  cheers: number;
  iCheer: boolean;
};

export type GuestLink = {
  id: string;
  hidePrices: boolean;
  allowReserve: boolean;
  expires: string | null;
  created: string;
};

export type GuestWish = {
  id: string;
  kind: WishKind;
  title: string;
  description: string | null;
  url: string | null;
  site: string | null;
  image: string | null;
  price: number | null;
  due: string | null;
  reserved: boolean;
  reservedHere: boolean;
};

export type ActionResult = { ok: true } | { ok: false; error: string };
