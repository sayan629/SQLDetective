import type { Metadata } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./globals.css";
import { site } from "@/config/site";
import { MotionProvider } from "@/components/shared/motion-provider";
import { GameSessionProvider } from "@/components/shared/game-session-provider";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";

export const metadata: Metadata = {
  title: {
    default: "SQL Detective | Every Query Reveals a Clue",
    template: "%s | SQL Detective",
  },
  description: site.description,
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <MotionProvider>
          <GameSessionProvider>
            <a className="skip-link" href="#main">
              Skip to content
            </a>
            <SiteHeader />
            {children}
            <SiteFooter />
          </GameSessionProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
