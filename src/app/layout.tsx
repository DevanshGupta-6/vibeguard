import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VibeGuard",
  description: "Defensive static auditor for web app repositories",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-zinc-950 text-zinc-100 antialiased">{children}</body>
    </html>
  );
}
