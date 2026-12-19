import type { Metadata } from "next";
import "@fontsource-variable/ibm-plex-sans/index.css";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: { default: "EquipSense · Industrial equipment intelligence", template: "%s · EquipSense" },
  description: "Review sensor readings, classify failure risk and plan maintenance in a local equipment workspace.",
  icons: { icon: "/mark.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem('equipsense-theme')==='dark')document.documentElement.dataset.theme='dark'}catch{}` }} />
        <a className="skip" href="#main">Skip to content</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
