import localFont from "next/font/local";

/** Geist Mono (SIL Open Font License), bundled so the client builds and runs with no network. The variable name matches chaincraft-web's. */
export const geistMono = localFont({
  src: "./GeistMono-latin.woff2",
  variable: "--font-geist-mono-face",
  display: "swap",
  weight: "100 900",
});
