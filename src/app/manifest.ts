import type { MetadataRoute } from "next";

/**
 * PWA de base Viraltor : permet l'installation sur Android (écran d'accueil)
 * et prépare la voie Play Store (TWA) documentée dans docs/mobile-stores-plan.md.
 * Les icônes PNG sont générées par le serveur (routes /icons/*.png) à partir
 * de l'identité visuelle du logo existant (src/app/icon.svg).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Viraltor — Meilleures solutions YouTube",
    short_name: "Viraltor",
    description:
      "Trouve les meilleurs tutoriels, cours et solutions sur YouTube dans le monde entier, avec traduction et doublage vocal IA. by Olikartor.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#070B14",
    theme_color: "#2563EB",
    lang: "fr",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
