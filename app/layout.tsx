import type { Metadata, Viewport } from "next";
import { Caveat, Golos_Text, PT_Mono } from "next/font/google";
import "./globals.css";

const hand = Caveat({ variable: "--font-hand", subsets: ["latin", "cyrillic"], weight: ["600", "700"] });
const ui = Golos_Text({ variable: "--font-ui", subsets: ["latin", "cyrillic"], weight: ["400", "500", "600"] });
const mono = PT_Mono({ variable: "--font-mono", subsets: ["latin", "cyrillic"], weight: "400" });

export const metadata: Metadata = {
  title: "Наши желания · Our Wishes",
  description: "Семейный вишлист · Family wishlist",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#14110e" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" data-theme="cork" className={`${hand.variable} ${ui.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
