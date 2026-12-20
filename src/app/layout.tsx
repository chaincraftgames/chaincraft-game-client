import type { Metadata, Viewport } from "next";

import { geistMono } from "@/fonts/fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "ChainCraft",
  description: "Play a ChainCraft game.",
  // The launch URL's fragment holds the player's token and the page must never send it on: no referrer at all.
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistMono.variable} antialiased`}>{children}</body>
    </html>
  );
}
