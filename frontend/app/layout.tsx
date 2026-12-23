import type { Metadata } from "next";
import { Geist } from "next/font/google";
import Analytics from "./analytics";
import { SITE } from "./backend";
import "./globals.css";

const font = Geist({ subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "Startup Globe",
  description: "Where the world's funded startups are, how much they raised, and which ones are now listed.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className={font.className}>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
