// Implements: FR-UI-001, FR-UI-002 — root layout: font tự host (next/font), metadata mặc định, Header + Footer.
import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, Cormorant_Garamond } from "next/font/google";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { vi as t } from "@/lib/i18n/vi";
import "./globals.css";

const heading = Cormorant_Garamond({
  subsets: ["latin", "vietnamese"],
  weight: "variable",
  display: "swap",
  variable: "--font-cormorant",
});

const body = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-be-vietnam",
});

export const metadata: Metadata = {
  title: { default: `${t.brand.name} — ${t.brand.tagline}`, template: `%s · ${t.brand.name}` },
  description: t.brand.description,
  applicationName: t.brand.name,
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: t.brand.name,
    title: `${t.brand.name} — ${t.brand.tagline}`,
    description: t.brand.description,
  },
};

export const viewport: Viewport = {
  themeColor: "#171326",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className={`${heading.variable} ${body.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col bg-bg font-body text-text">
        <a
          href="#main-content"
          className="sr-only rounded-md bg-gold px-4 py-2 text-on-gold focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
        >
          {t.common.skipToContent}
        </a>
        <SiteHeader />
        <main id="main-content" tabIndex={-1} className="flex w-full flex-1 flex-col focus:outline-none">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
