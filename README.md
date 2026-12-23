# Viraltor — AI YouTube Knowledge & Solutions Search Engine

> by **OLIK Labs** · Écosystème **Olikartor**

**Viraltor** est un moteur de recherche YouTube propulsé par l'IA qui identifie les meilleurs tutoriels, cours, astuces et solutions sur YouTube dans le monde entier, sans barrière de langue ni de pays.

## Critères d'analyse IA (Score Viraltor 0–100)
1. **Vélocité (Vues / Période — 50 %)** — détecte les vidéos qui explosent le plus vite (vues/jour + bonus fraîcheur).
2. **Ratio Likes / Dislikes (25 %)** — mesure l'approbation réelle (Return YouTube Dislike + ratio Likes/Vues).
3. **Volume & Sentiment IA des commentaires (25 %)** — analyse les top commentaires via Groq IA (Positif / Mitigé / Négatif) et synthétise les retours.
4. **Recherche mondiale & Traduction automatique** — traduit la requête dans plusieurs langues majeures (EN, FR, ES…), fusionne les meilleures pépites mondiales et traduit titres & résumés dans la langue de l'utilisateur.
5. **Filtre optionnel post-recherche : Date de création de la chaîne** — permet de trancher entre chaînes établies (> 3 ans), nouvelles pépites (< 2 ans) ou chaînes récentes (< 1 an).

## Stack
- Next.js 14 (App Router) · TypeScript · Tailwind CSS
- Supabase (PostgreSQL + RLS)
- YouTube Data API v3 · Return YouTube Dislike · Groq LLM
