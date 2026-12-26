/**
 * Historique Viraltor (demande d'Olivier, 26/12/2026) : en plus de la
 * Bibliothèque (solutions sauvegardées volontairement), retrouver les
 * recherches faites et les vidéos/solutions ouvertes — comme l'historique
 * YouTube. Stockage local navigateur en attendant les comptes utilisateurs :
 * aucun compte requis, les données restent chez l'utilisateur.
 * Logique pure et testable (scripts/verify-history.mjs).
 */
import type { ViraltorVideoResult } from "./types";

export const SEARCH_HISTORY_KEY = "viraltor.history.searches.v2";
export const WATCH_HISTORY_KEY = "viraltor.history.watch.v2";
/** Ancienne liste de requêtes (chaînes) affichée en barre latérale. */
export const LEGACY_HISTORY_KEY = "viraltor.history.v1";

export const MAX_SEARCH_HISTORY = 50;
export const MAX_WATCH_HISTORY = 100;

export type SearchHistoryEntry = {
  query: string;
  /** Date/heure de la recherche (epoch ms). */
  at: number;
  /** Nombre de solutions affichées (null si inconnu, ex. migration). */
  resultCount: number | null;
  lang?: string;
  worldwide?: boolean;
};

export type WatchHistoryEntry = {
  video: ViraltorVideoResult;
  /** Date/heure d'ouverture (epoch ms). */
  at: number;
  /** Langue de doublage/interface au moment de l'ouverture, si connue. */
  dubLang?: string;
  /** Requête d'origine, si la vidéo vient d'une recherche. */
  query?: string;
};

function normQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Ajoute une recherche en tête, dédupliquée (remontée), bornée. */
export function addSearchHistory(
  list: SearchHistoryEntry[],
  entry: SearchHistoryEntry,
  max: number = MAX_SEARCH_HISTORY
): SearchHistoryEntry[] {
  const q = entry.query.trim();
  if (!q) return list;
  const key = normQuery(q);
  return [{ ...entry, query: q }, ...list.filter((e) => normQuery(e.query) !== key)].slice(
    0,
    Math.max(1, max)
  );
}

/** Ajoute une vidéo ouverte en tête, dédupliquée par videoId, bornée. */
export function addWatchHistory(
  list: WatchHistoryEntry[],
  entry: WatchHistoryEntry,
  max: number = MAX_WATCH_HISTORY
): WatchHistoryEntry[] {
  if (!entry.video?.videoId) return list;
  return [entry, ...list.filter((e) => e.video.videoId !== entry.video.videoId)].slice(
    0,
    Math.max(1, max)
  );
}

export function removeSearchHistory(
  list: SearchHistoryEntry[],
  query: string
): SearchHistoryEntry[] {
  const key = normQuery(query);
  return list.filter((e) => normQuery(e.query) !== key);
}

export function removeWatchHistory(
  list: WatchHistoryEntry[],
  videoId: string
): WatchHistoryEntry[] {
  return list.filter((e) => e.video.videoId !== videoId);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/**
 * Parse l'historique des recherches stocké. Accepte le nouveau format
 * (objets) et migre l'ancien format (liste de chaînes, sans date ni
 * nombre de solutions : at = 0, resultCount = null).
 */
export function parseSearchHistory(raw: string | null): SearchHistoryEntry[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const out: SearchHistoryEntry[] = [];
    for (const item of data) {
      if (typeof item === "string" && item.trim()) {
        out.push({ query: item.trim(), at: 0, resultCount: null });
      } else if (isRecord(item) && typeof item.query === "string" && item.query.trim()) {
        out.push({
          query: item.query.trim(),
          at: typeof item.at === "number" && item.at > 0 ? item.at : 0,
          resultCount: typeof item.resultCount === "number" ? item.resultCount : null,
          lang: typeof item.lang === "string" ? item.lang : undefined,
          worldwide: typeof item.worldwide === "boolean" ? item.worldwide : undefined,
        });
      }
    }
    // Déduplication en gardant l'entrée la plus récente (première occurrence).
    const seen = new Set<string>();
    return out
      .filter((e) => {
        const k = normQuery(e.query);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, MAX_SEARCH_HISTORY);
  } catch {
    return [];
  }
}

export function parseWatchHistory(raw: string | null): WatchHistoryEntry[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const out: WatchHistoryEntry[] = [];
    for (const item of data) {
      if (!isRecord(item) || !isRecord(item.video)) continue;
      const video = item.video as unknown as ViraltorVideoResult;
      if (typeof video.videoId !== "string" || !video.videoId) continue;
      out.push({
        video,
        at: typeof item.at === "number" && item.at > 0 ? item.at : 0,
        dubLang: typeof item.dubLang === "string" ? item.dubLang : undefined,
        query: typeof item.query === "string" ? item.query : undefined,
      });
    }
    const seen = new Set<string>();
    return out
      .filter((e) => {
        if (seen.has(e.video.videoId)) return false;
        seen.add(e.video.videoId);
        return true;
      })
      .slice(0, MAX_WATCH_HISTORY);
  } catch {
    return [];
  }
}
