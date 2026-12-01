import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { THEME_SCRIPT } from "@/lib/theme-script";

import { Providers } from "./providers";
import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Dispatch Assistant", template: "%s · Dispatch Assistant" },
  description: "Dispatch management for small fleets and owner-operators.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme script sets the class and color-scheme before hydration.
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col bg-muted/30">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
