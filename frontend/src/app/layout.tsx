import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/inter-tight";
import "./globals.css";
import Toaster from "@/components/Toaster";

export const metadata: Metadata = { title: "AI Studio Portal", description: "AI content studio for Shopify stores" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f4f4f6] text-slate-900 antialiased">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
