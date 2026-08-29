import type { Metadata, Viewport } from "next";
import "./globals.css";
import "@/styles/tokens.css";

export const metadata: Metadata = {
  title: "Stanchion — plan the line, run the drop, prove every decision",
  description:
    "Operations platform for capacity-constrained IRL product launches. Map the line, publish the rules, run the entrance, and prove what every party was told.",
};

export const viewport: Viewport = {
  themeColor: "#0b0d10",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
