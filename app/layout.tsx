import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tree GPT",
  description: "Local-first GPT-like tree conversation workspace",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
