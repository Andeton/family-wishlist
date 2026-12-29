import type { Metadata } from "next";
import { Caveat, Comfortaa, Golos_Text, Playfair_Display, Press_Start_2P, PT_Mono } from "next/font/google";
import "./globals.css";

const hand = Caveat({ variable: "--font-hand", subsets: ["latin", "cyrillic"], weight: ["600", "700"] });
const ui = Golos_Text({ variable: "--font-ui", subsets: ["latin", "cyrillic"], weight: ["400", "500", "600"] });
// шрифты отдельных тем: заранее не подгружаем, браузер возьмёт их, только когда тема включена
const head = Playfair_Display({ variable: "--font-head", subsets: ["latin", "cyrillic"], weight: ["700", "900"], preload: false });
const cute = Comfortaa({ variable: "--font-cute", subsets: ["latin", "cyrillic"], weight: ["500", "700"], preload: false });
const pixel = Press_Start_2P({ variable: "--font-pixel", subsets: ["latin", "cyrillic"], weight: "400", preload: false });
const mono = PT_Mono({ variable: "--font-mono", subsets: ["latin", "cyrillic"], weight: "400" });

export const metadata: Metadata = {
  title: "Наши желания · Our Wishes",
  description: "Семейный вишлист · Family wishlist",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" data-theme="cork" className={`${hand.variable} ${ui.variable} ${mono.variable} ${head.variable} ${pixel.variable} ${cute.variable}`}>
      <body>{children}</body>
    </html>
  );
}
