import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans, Fira_Code } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

const firaCode = Fira_Code({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Viraltor — Moteur de recherche IA des meilleures solutions YouTube",
  description:
    "Trouve les meilleurs tutoriels, cours et solutions sur YouTube dans le monde entier — classés par vélocité (vues/période), ratio likes/dislikes, sentiment IA des commentaires et traduction auto. by Olikartor.",
  applicationName: "Viraltor",
  appleWebApp: {
    capable: true,
    title: "Viraltor",
    statusBarStyle: "black-translucent",
  },
};

// Téléphone d'abord : viewport plein écran (safe areas iPhone) + couleur de thème.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#2563EB",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="fr"
      suppressHydrationWarning
      className={`${inter.variable} ${jakarta.variable} ${firaCode.variable}`}
    >
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
