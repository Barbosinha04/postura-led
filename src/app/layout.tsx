import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Unbounded } from "next/font/google";
import "./globals.css";

const unbounded = Unbounded({ subsets: ["latin"], variable: "--font-unbounded", weight: ["400", "600", "800", "900"] });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", weight: ["400", "600"] });

export const metadata: Metadata = {
  title: { default: "Postura LED — sua coluna em neon", template: "%s · Postura LED" },
  description: "Correção de postura em tempo real com a webcam. Tudo roda no seu navegador: nenhuma imagem sai do seu computador.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const viewport: Viewport = { themeColor: "#05070a", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: extensões do navegador (ex.: ColorZilla → cz-shortcut-listen) injetam
    // atributos em <html>/<body> antes do React carregar. Vale só para os atributos destes dois elementos.
    <html lang="pt-BR" className={`${unbounded.variable} ${inter.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <body className="grao" suppressHydrationWarning>{children}</body>
    </html>
  );
}
