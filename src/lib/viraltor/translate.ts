/**
 * Traduction des résultats affichés : logique pure (testable sans clés API).
 *
 * Objectif (retour d'Olivier, 26/12/2026) : quand l'utilisateur change de
 * langue, TOUTES les solutions affichées par le scan Viraltor doivent être
 * traduites — pas seulement les 15 premières. On découpe donc en lots,
 * on réutilise un cache par vidéo+langue, et on applique les traductions
 * au fur et à mesure sans bloquer l'affichage.
 */

export type TranslatedFields = {
  videoId: string;
  translatedTitle: string;
  aiSummary: string;
  sentimentReason: string;
};

export type TranslatableResult = {
  videoId: string;
  originalTitle: string;
  originalLang: string;
  translatedTitle: string;
  aiSummary: string;
  sentimentReason: string;
  isTranslated: boolean;
  translatedLang?: string;
};

/**
 * Le badge « Traduit auto » ne doit s'afficher que si le titre affiché est
 * RÉELLEMENT traduit dans la langue demandée (test live : badge présent
 * dès le clic, sur des titres encore originaux ou dans l'ancienne langue
 * pendant la progression).
 */
export function isTitleTranslated(
  v: Pick<TranslatableResult, "originalTitle" | "originalLang" | "translatedTitle" | "isTranslated" | "translatedLang">,
  lang: string
): boolean {
  if (!v.isTranslated) return false;
  // Déjà dans la langue cible à l'origine : pas un titre traduit.
  if (
    v.originalLang &&
    v.originalLang.toLowerCase().slice(0, 2) === lang.toLowerCase().slice(0, 2)
  ) {
    return false;
  }
  if (!v.translatedTitle?.trim()) return false;
  if (v.translatedTitle.trim().toLowerCase() === v.originalTitle.trim().toLowerCase()) {
    return false;
  }
  if (v.translatedLang && v.translatedLang.toLowerCase().slice(0, 2) !== lang.toLowerCase().slice(0, 2)) {
    return false;
  }
  return true;
}

/** Taille d'un lot envoyé à /api/translate (le serveur re-découpe au besoin). */
export const TRANSLATE_CHUNK_SIZE = 12;
/** Nombre de lots traduits en parallèle côté client. */
export const TRANSLATE_PARALLEL_CHUNKS = 2;

export function translationCacheKey(videoId: string, lang: string): string {
  return `${videoId}:${lang.toLowerCase().slice(0, 2)}`;
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  const safeSize = Math.max(1, Math.floor(size) || 1);
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

/**
 * Sépare les résultats déjà traduits (cache) de ceux à demander au serveur.
 * Déduplique par videoId pour ne jamais payer deux fois la même traduction.
 */
export function planTranslation<T extends { videoId: string }>(
  results: T[],
  cache: Map<string, TranslatedFields>,
  lang: string
): { cached: Map<string, TranslatedFields>; missing: T[] } {
  const cached = new Map<string, TranslatedFields>();
  const missing: T[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    if (seen.has(r.videoId)) continue;
    seen.add(r.videoId);
    const hit = cache.get(translationCacheKey(r.videoId, lang));
    if (hit) cached.set(r.videoId, hit);
    else missing.push(r);
  }
  return { cached, missing };
}

/** Applique une map de traductions à une liste de résultats (immuable). */
export function applyTranslations<T extends TranslatableResult>(
  results: T[],
  translations: Map<string, TranslatedFields>,
  lang: string
): T[] {
  if (translations.size === 0) return results;
  return results.map((v) => {
    const tr = translations.get(v.videoId);
    if (!tr) return v;
    return {
      ...v,
      translatedTitle: tr.translatedTitle || v.translatedTitle,
      aiSummary: tr.aiSummary || v.aiSummary,
      sentimentReason: tr.sentimentReason || v.sentimentReason,
      isTranslated:
        (tr.translatedTitle || "").trim().toLowerCase() !==
        v.originalTitle.trim().toLowerCase(),
      translatedLang: lang.toLowerCase().slice(0, 2),
    };
  });
}
