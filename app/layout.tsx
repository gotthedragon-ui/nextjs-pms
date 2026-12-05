import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Thai, Noto_Serif_Thai } from "next/font/google";
import AppShell from "@/components/AppShell";
import { getSessionUser } from "@/lib/auth";
import "./globals.css";

const ui = IBM_Plex_Sans_Thai({ subsets: ["thai", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-plex-thai", display: "swap" });
const display = Noto_Serif_Thai({ subsets: ["thai", "latin"], weight: ["600"], variable: "--font-serif-thai", display: "swap" });

export const metadata: Metadata = { title: "BUTIK HOTEL — ระบบจัดการห้องพักโรงแรม", description: "ระบบจัดการห้องพัก BUTIK HOTEL (30 ห้อง)" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#143f38" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  return (
    <html lang="th" className={`${ui.variable} ${display.variable}`}>
      <body>
        <AppShell initialUser={user}>{children}</AppShell>
      </body>
    </html>
  );
}
