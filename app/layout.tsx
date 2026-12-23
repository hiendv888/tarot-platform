import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tarot",
  description: "Website xem bài tarot — đang xây dựng.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
