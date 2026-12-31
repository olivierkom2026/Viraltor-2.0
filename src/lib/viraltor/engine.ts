import type {
  CommentSentiment,
  ViraltorSearchResponse,
  ViraltorVideoResult,
} from "./types";
import { callViraltorAI } from "./ai";
import { parseYouTubeVideoId } from "./youtube-link";

const YT_BASE = "https://www.googleapis.com/youtube/v3";

export const SUPPORTED_LANGS = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "pt", label: "Português" },
  { code: "de", label: "Deutsch" },
  { code: "it", label: "Italiano" },
  { code: "ar", label: "العربية" },
  { code: "hi", label: "हिन्दी" },
  { code: "zh", label: "中文" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "tr", label: "Türkçe" },
] as const;

// Cache mémoire 15 minutes pour accélérer les recherches répétées et préserver le quota YouTube
const SEARCH_CACHE = new Map<string, { expiresAt: number; data: ViraltorSearchResponse }>();
const CACHE_TTL_MS = 15 * 60 * 1000;

function getYouTubeKey(): string {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new Error("YOUTUBE_API_KEY manquante dans .env.local");
  return key;
}

function parseIsoDuration(iso?: string): string {
  if (!iso) return "";
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return "";
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const s = Number(m[3] || 0);
  if (h > 0) {
    return `${h}:${String(min).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${min}:${String(s).padStart(2, "0")}`;
}

async function callAiJson<T>(system: string, user: string, fallback: T): Promise<T> {
  const res = await callViraltorAI({
    system,
    prompt: user,
    jsonMode: true,
    temperature: 0.2,
    maxTokens: 2800,
  });
  if (!res?.text) return fallback;
  try {
    const cleaned = res.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

type SearchQuerySpec = {
  lang: string;
  query: string;
  recentOnly?: boolean;
  borderless?: boolean;
};

const ALL_LANG_CODES = SUPPORTED_LANGS.map((l) => l.code);

/**
 * 1) Traduction automatique de la requête dans TOUTES les 12 langues prises en charge
 *    par Viraltor (fr, en, es, pt, de, it, ar, hi, zh, ja, ko, tr) en 1 seul appel Gemini.
 *    Grâce à la découverte YouTube 0-quota, les 12 langues sont scannées en parallèle
 *    puis comparées entre elles sur le même barème Viraltor !
 */
async function buildSmartWorldwideQueries(
  query: string,
  targetLang: string,
  worldwide: boolean
): Promise<{ specs: SearchQuerySpec[]; shortFallbackEn: string }> {
  const cleanWords = query
    .replace(/[.,!?;:()[\]"'«»/\\-]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 4)
    .join(" ");
  const basicFallback = cleanWords || query;

  if (!worldwide) {
    return {
      specs: [{ lang: targetLang, query }],
      shortFallbackEn: basicFallback,
    };
  }

  const transSystem = `Tu es le traducteur de recherche YouTube MONDIALE de Viraltor.
Pour la requête utilisateur donnée :
1. Donne "shortEn" : 3 à 4 mots-clés anglais ultra-efficaces sur YouTube.
2. Traduis OBLIGATOIREMENT la requête en une formulation YouTube COURTE (3 à 5 mots-clés naturels) dans CHACUNE des 12 langues suivantes (clés en minuscules) :
fr, en, es, pt, de, it, ar, hi, zh, ja, ko, tr.
3. Écris chaque traduction dans l'écriture native de la langue : hindi en devanagari (jamais en anglais ni en romanisation), japonais en kana/kanji (jamais « EC » ni romaji), arabe en arabe, chinois en caractères chinois, coréen en hangul. Traduis aussi les termes métier (ex. e-commerce, produits gagnants) dans la langue cible.
Réponds STRICTEMENT en JSON valide :
{"shortEn":"...","translations":{"fr":"...","en":"...","es":"...","pt":"...","de":"...","it":"...","ar":"...","hi":"...","zh":"...","ja":"...","ko":"...","tr":"..."}}`;

  let parsed = await callAiJson<{
    shortEn?: string;
    translations?: Record<string, string>;
  }>(transSystem, `Requête utilisateur : "${query}"`, {
    shortEn: basicFallback,
    translations: {},
  });

  // Normalisation insensible à la casse des clés renvoyées par l'IA
  const normTranslations = (raw?: Record<string, string>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw ?? {})) {
      if (typeof v === "string" && v.trim().length >= 2) {
        out[k.toLowerCase().slice(0, 2)] = v.trim();
      }
    }
    return out;
  };

  // Validation d'écriture : une traduction hi/ja/ar/zh/ko sans caractères natifs est rejetée
  const NATIVE_SCRIPT: Record<string, RegExp> = {
    hi: /[\u0900-\u097F]/,
    ja: /[\u3040-\u30FF\u4E00-\u9FFF]/,
    ar: /[\u0600-\u06FF]/,
    zh: /[\u4E00-\u9FFF]/,
    ko: /[\uAC00-\uD7AF]/,
  };
  const validTranslations = (raw: Record<string, string>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      const script = NATIVE_SCRIPT[k];
      if (!script || script.test(v)) out[k] = v;
    }
    return out;
  };

  let translations = validTranslations(normTranslations(parsed.translations));

  // Si moins de 8 langues ont été traduites (ex. réponse IA partielle), on relance une passe dédiée
  if (Object.keys(translations).length < 12) {
    const retry = await callAiJson<{ translations?: Record<string, string> }>(
      `Traduis "${query}" dans ces 12 langues (3-5 mots YouTube chacune, écriture native obligatoire : hindi en devanagari, japonais en kana/kanji sans romaji ni "EC", arabe, chinois, coréen en hangul). JSON strict uniquement: {"translations":{"fr":"","en":"","es":"","pt":"","de":"","it":"","ar":"","hi":"","zh":"","ja":"","ko":"","tr":""}}`,
      query,
      { translations: {} }
    );
    translations = { ...validTranslations(normTranslations(retry.translations)), ...translations };
  }

  const shortFallbackEn = parsed.shortEn?.trim() || translations["en"] || basicFallback;
  const specs: SearchQuerySpec[] = [];

  for (const code of ALL_LANG_CODES) {
    const q = translations[code] || (code === targetLang ? query : shortFallbackEn);
    specs.push({ lang: code, query: q });
  }

  // Passe fraîcheur mondiale (< 12 mois) en plus des 12 langues
  specs.push({
    lang: "en",
    query: shortFallbackEn,
    recentOnly: true,
    borderless: true,
  });

  return { specs, shortFallbackEn };
}

type RawYtVideo = {
  videoId: string;
  queryLang: string;
  title: string;
  description: string;
  publishedAt: string;
  thumbnailUrl: string;
  duration: string;
  channelId: string;
  channelTitle: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
};

const INNERTUBE_LOCALE: Record<string, { hl: string; gl: string }> = {
  fr: { hl: "fr", gl: "FR" },
  en: { hl: "en", gl: "US" },
  es: { hl: "es", gl: "ES" },
  pt: { hl: "pt", gl: "BR" },
  de: { hl: "de", gl: "DE" },
  it: { hl: "it", gl: "IT" },
  ar: { hl: "ar", gl: "SA" },
  hi: { hl: "hi", gl: "IN" },
  zh: { hl: "zh-CN", gl: "TW" },
  ja: { hl: "ja", gl: "JP" },
  ko: { hl: "ko", gl: "KR" },
  tr: { hl: "tr", gl: "TR" },
};

function extractInnertubeVideoIds(node: unknown, out: string[], seen: Set<string>, limit: number): void {
  if (!node || typeof node !== "object" || out.length >= limit) return;
  const rec = node as Record<string, unknown>;
  const vr = rec.videoRenderer as Record<string, unknown> | undefined;
  if (vr && typeof vr.videoId === "string" && vr.videoId.length === 11) {
    if (!seen.has(vr.videoId)) {
      seen.add(vr.videoId);
      out.push(vr.videoId);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      if (out.length >= limit) break;
      extractInnertubeVideoIds(item, out, seen, limit);
    }
  } else {
    for (const key of Object.keys(rec)) {
      if (out.length >= limit) break;
      extractInnertubeVideoIds(rec[key], out, seen, limit);
    }
  }
}

/**
 * Découverte YouTube Innertube JSON (0 unité de quota search.list, zéro blocage cookie/HTML) :
 * Exécute la recherche YouTube nativement pour CHAQUE langue et région (hl/gl) parmi les 12 langues
 * prises en charge par Viraltor, puis enrichit les stats via l'API officielle videos.list.
 */
async function discoverYouTubeWebIds(
  q: SearchQuerySpec,
  limit: number
): Promise<{ videoId: string; queryLang: string }[]> {
  const locale = INNERTUBE_LOCALE[q.lang] ?? { hl: "en", gl: "US" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const payload: Record<string, unknown> = {
      context: {
        client: {
          clientName: "WEB",
          clientVersion: "2.20240726.00.00",
          hl: locale.hl,
          gl: locale.gl,
        },
      },
      query: q.query,
    };
    if (q.recentOnly) {
      payload.params = "EgIIBQ%3D%3D"; // Cette année
    }

    const res = await fetch("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = await res.json();
    const ids: string[] = [];
    extractInnertubeVideoIds(json, ids, new Set<string>(), limit);
    return ids.map((videoId) => ({ videoId, queryLang: q.lang }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function runBatchedSearch(
  queries: SearchQuerySpec[],
  maxPerQuery: number,
  relaxed = false
): Promise<{ seen: Map<string, string>; quotaExceeded: boolean }> {
  const apiKey = getYouTubeKey();
  const oneYearAgoIso = new Date(Date.now() - 365 * 86400000).toISOString();
  const seen = new Map<string, string>();
  let quotaExceeded = false;

  // Étape 1 : Découverte YouTube publique en parallèle sur TOUTES les 12 langues (0 unité de quota search.list !)
  const webBatches = await Promise.all(
    queries.map((q) => discoverYouTubeWebIds(q, q.recentOnly ? 6 : maxPerQuery))
  );
  // Distribution équitable par langue : on prend en round-robin pour qu'aucune langue n'écrase les 11 autres
  const maxBatchLen = Math.max(0, ...webBatches.map((b) => b.length));
  for (let round = 0; round < maxBatchLen; round++) {
    for (const batch of webBatches) {
      const item = batch[round];
      if (item && !seen.has(item.videoId)) {
        seen.set(item.videoId, item.queryLang);
      }
    }
  }

  // Si la découverte 0-quota a déjà trouvé des vidéos, on passe directement à l'API officielle videos.list !
  if (seen.size >= 8) {
    return { seen, quotaExceeded: false };
  }

  // Étape 2 (secours) : API officielle youtube/v3/search si la découverte web a renvoyé peu de résultats
  const results = await Promise.all(
    queries.map(async (q) => {
      const params = new URLSearchParams({
        part: "snippet",
        type: "video",
        q: q.query,
        maxResults: String(q.recentOnly ? 10 : maxPerQuery),
        order: "relevance",
        key: apiKey,
      });
      if (!relaxed) {
        params.set("videoEmbeddable", "true");
      }
      if (!q.borderless && !relaxed && q.lang && q.lang !== "global") {
        params.set("relevanceLanguage", q.lang);
      }
      if (q.recentOnly && !relaxed) {
        params.set("publishedAfter", oneYearAgoIso);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${YT_BASE}/search?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (res.status === 403 || res.status === 429) {
          const errTxt = await res.text().catch(() => "");
          if (/quota/i.test(errTxt) || res.status === 429) quotaExceeded = true;
          return [];
        }
        if (!res.ok) return [];
        const json = (await res.json()) as {
          items?: { id?: { videoId?: string } }[];
        };
        return (json.items ?? [])
          .map((it) => it.id?.videoId)
          .filter((id): id is string => Boolean(id))
          .map((videoId) => ({ videoId, queryLang: q.lang }));
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
      }
    })
  );

  for (const batch of results) {
    for (const item of batch) {
      if (!seen.has(item.videoId)) seen.set(item.videoId, item.queryLang);
    }
  }

  return { seen, quotaExceeded };
}

/** 2) Recherche YouTube mondiale avec filet de sécurité anti-0-résultat */
async function searchYouTubeReliable(
  queries: SearchQuerySpec[],
  shortFallbackEn: string,
  originalQuery: string,
  maxPerQuery = 6
): Promise<RawYtVideo[]> {
  const apiKey = getYouTubeKey();

  let { seen, quotaExceeded } = await runBatchedSearch(queries, maxPerQuery, false);

  // Filet de sécurité : si la 1re passe renvoie 0 résultat (et pas un dépassement de quota),
  // on relance une recherche élargie simplifiée pour garantir un résultat comme sur YouTube !
  if (seen.size === 0 && !quotaExceeded) {
    const fallbackSpecs: SearchQuerySpec[] = [
      { lang: "en", query: shortFallbackEn, borderless: true },
      { lang: "global", query: originalQuery, borderless: true },
    ];
    const retry = await runBatchedSearch(fallbackSpecs, 10, true);
    seen = retry.seen;
    quotaExceeded = retry.quotaExceeded;
  }

  if (seen.size === 0 && quotaExceeded) {
    throw new Error(
      "Le quota gratuit quotidien de l'API YouTube Data v3 est temporairement atteint. Réessaie dans quelques instants ou ajoute une seconde clé YouTube."
    );
  }

  const videoIds = Array.from(seen.keys()).slice(0, 50);
  return fetchVideosByIds(videoIds, seen);
}

/** Enrichit des IDs vidéo via l'API officielle videos.list (stats, durée, miniature). */
async function fetchVideosByIds(
  videoIds: string[],
  seen: Map<string, string>
): Promise<RawYtVideo[]> {
  if (videoIds.length === 0) return [];
  const apiKey = getYouTubeKey();

  const vParams = new URLSearchParams({
    part: "snippet,statistics,contentDetails",
    id: videoIds.join(","),
    key: apiKey,
  });
  const vRes = await fetch(`${YT_BASE}/videos?${vParams.toString()}`, {
    cache: "no-store",
  });
  if (!vRes.ok) return [];
  const vJson = (await vRes.json()) as {
    items?: {
      id: string;
      snippet?: {
        title?: string;
        description?: string;
        publishedAt?: string;
        channelId?: string;
        channelTitle?: string;
        defaultAudioLanguage?: string;
        defaultLanguage?: string;
        thumbnails?: {
          high?: { url?: string };
          medium?: { url?: string };
        };
      };
      statistics?: {
        viewCount?: string;
        likeCount?: string;
        commentCount?: string;
      };
      contentDetails?: { duration?: string };
    }[];
  };

  return (vJson.items ?? []).map((v) => {
    const detected =
      v.snippet?.defaultAudioLanguage?.slice(0, 2) ||
      v.snippet?.defaultLanguage?.slice(0, 2) ||
      seen.get(v.id) ||
      "en";
    return {
      videoId: v.id,
      queryLang: detected === "global" ? "en" : detected.toLowerCase(),
      title: v.snippet?.title ?? "",
      description: v.snippet?.description ?? "",
      publishedAt: v.snippet?.publishedAt ?? new Date().toISOString(),
      thumbnailUrl:
        v.snippet?.thumbnails?.high?.url ??
        v.snippet?.thumbnails?.medium?.url ??
        `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      duration: parseIsoDuration(v.contentDetails?.duration),
      channelId: v.snippet?.channelId ?? "",
      channelTitle: v.snippet?.channelTitle ?? "YouTube",
      viewCount: Number(v.statistics?.viewCount ?? 0),
      likeCount: Number(v.statistics?.likeCount ?? 0),
      commentCount: Number(v.statistics?.commentCount ?? 0),
    };
  });
}

async function fetchChannelCreationDates(
  channelIds: string[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = Array.from(new Set(channelIds.filter(Boolean)));
  if (unique.length === 0) return map;

  const params = new URLSearchParams({
    part: "snippet",
    id: unique.join(","),
    key: getYouTubeKey(),
  });
  try {
    const res = await fetch(`${YT_BASE}/channels?${params.toString()}`, {
      cache: "no-store",
    });
    if (!res.ok) return map;
    const json = (await res.json()) as {
      items?: { id: string; snippet?: { publishedAt?: string } }[];
    };
    for (const ch of json.items ?? []) {
      if (ch.snippet?.publishedAt) map.set(ch.id, ch.snippet.publishedAt);
    }
  } catch {
    // non bloquant
  }
  return map;
}

async function fetchDislikes(
  videoId: string
): Promise<{ likes: number; dislikes: number } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    const res = await fetch(
      `https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(videoId)}`,
      { signal: controller.signal, cache: "no-store" }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { likes?: number; dislikes?: number };
    if (typeof json.dislikes === "number" && typeof json.likes === "number") {
      return { likes: json.likes, dislikes: json.dislikes };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTopComments(videoId: string, maxResults = 6): Promise<string[]> {
  try {
    const params = new URLSearchParams({
      part: "snippet",
      videoId,
      order: "relevance",
      maxResults: String(maxResults),
      textFormat: "plainText",
      key: getYouTubeKey(),
    });
    const res = await fetch(`${YT_BASE}/commentThreads?${params.toString()}`, {
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      items?: {
        snippet?: {
          topLevelComment?: { snippet?: { textDisplay?: string } };
        };
      }[];
    };
    return (json.items ?? [])
      .map((i) => i.snippet?.topLevelComment?.snippet?.textDisplay?.trim() ?? "")
      .filter((t) => t.length > 4)
      .map((t) => t.slice(0, 200));
  } catch {
    return [];
  }
}

type AiVideoAnalysis = {
  videoId: string;
  detectedLang?: string;
  translatedTitle: string;
  sentiment: CommentSentiment;
  sentimentReason: string;
  aiSummary: string;
};

async function analyzeVideosWithAi(
  videos: { video: RawYtVideo; comments: string[] }[],
  targetLang: string,
  userQuery: string
): Promise<Map<string, AiVideoAnalysis>> {
  const map = new Map<string, AiVideoAnalysis>();
  if (videos.length === 0) return map;

  const langName =
    SUPPORTED_LANGS.find((l) => l.code === targetLang)?.label ?? targetLang;

  const payload = videos.map(({ video, comments }) => ({
    videoId: video.videoId,
    title: video.title,
    lang: video.queryLang,
    description: video.description.slice(0, 180),
    comments: comments.slice(0, 5),
  }));

  const res = await callAiJson<{ items?: AiVideoAnalysis[] }>(
    `Tu es le moteur IA mondial de Viraltor. Pour CHAQUE vidéo YouTube fournie (quelle que soit sa langue d'origine dans le monde), réponds STRICTEMENT en JSON {"items":[...]} intégralement en ${langName} :
- videoId: identique à l'entrée
- detectedLang: code ISO 2 lettres réel de la langue du titre original (ex: "en", "fr", "es", "hi", "zh", "ja", "ko", "pt", "de", "ar", "tr", "it"...)
- translatedTitle: titre traduit naturellement en ${langName} (OBLIGATOIREMENT en ${langName})
- sentiment: "positive", "mixed", "negative" ou "unknown"
- sentimentReason: 1 phrase courte en ${langName} résumant les commentaires
- aiSummary: 1 à 2 phrases concises en ${langName} sur la valeur de cette solution pour "${userQuery}"`,
    JSON.stringify(payload),
    { items: [] }
  );

  for (const item of res.items ?? []) {
    if (item?.videoId) map.set(item.videoId, item);
  }
  return map;
}

/**
 * Moteur principal Viraltor — recherche mondiale blindée (multi-langues + filet anti-0-résultat + cache 15 min),
 * classement strict par Score Viraltor (50 % vélocité · 25 % likes/dislikes · 25 % commentaires + sentiment IA).
 */
export async function runViraltorSearch(options: {
  query: string;
  targetLang?: string;
  worldwide?: boolean;
}): Promise<ViraltorSearchResponse> {
  const query = options.query.trim();
  const targetLang = (options.targetLang || "fr").toLowerCase().slice(0, 2);
  const worldwide = options.worldwide !== false;

  // Lien YouTube collé : vidéo exacte seule, à ouvrir directement.
  // Ajout à part (Olivier, 31/12/2026) : une requête texte ne passe
  // jamais par ici, le principe de recherche existant est inchangé.
  const directVideoId = parseYouTubeVideoId(query);
  if (directVideoId) {
    const rawVideos = await fetchVideosByIds(
      [directVideoId],
      new Map([[directVideoId, targetLang]])
    );
    if (rawVideos.length === 0) {
      return {
        query,
        targetLang,
        worldwide,
        searchedQueries: [],
        totalCandidates: 0,
        directVideoId,
        results: [],
        generatedAt: new Date().toISOString(),
      };
    }
    return buildSearchResponse({
      query,
      targetLang,
      worldwide,
      searchedQueries: [],
      rawVideos,
      directVideoId,
    });
  }

  const cacheKey = `${query.toLowerCase()}|${targetLang}|${worldwide ? "1" : "0"}`;
  const cached = SEARCH_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const { specs: searchedQueries, shortFallbackEn } = await buildSmartWorldwideQueries(
    query,
    targetLang,
    worldwide
  );
  const rawVideos = await searchYouTubeReliable(
    searchedQueries,
    shortFallbackEn,
    query,
    worldwide ? 4 : 15
  );

  if (rawVideos.length === 0) {
    return {
      query,
      targetLang,
      worldwide,
      searchedQueries: searchedQueries
        .filter((s) => !s.recentOnly)
        .map((s) => ({ lang: s.lang, query: s.query })),
      totalCandidates: 0,
      results: [],
      generatedAt: new Date().toISOString(),
    };
  }

  const response = await buildSearchResponse({
    query,
    targetLang,
    worldwide,
    searchedQueries: searchedQueries
      .filter((s) => !s.recentOnly)
      .map((s) => ({ lang: s.lang, query: s.query })),
    rawVideos,
  });

  SEARCH_CACHE.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: response });
  if (SEARCH_CACHE.size > 40) {
    const oldestKey = SEARCH_CACHE.keys().next().value;
    if (oldestKey) SEARCH_CACHE.delete(oldestKey);
  }

  return response;
}

/** Scoring Viraltor + réponse, partagé recherche texte et lien direct. */
async function buildSearchResponse(options: {
  query: string;
  targetLang: string;
  worldwide: boolean;
  searchedQueries: { lang: string; query: string }[];
  rawVideos: RawYtVideo[];
  directVideoId?: string;
}): Promise<ViraltorSearchResponse> {
  const { query, targetLang, worldwide, searchedQueries, rawVideos, directVideoId } =
    options;
  const now = Date.now();
  const scoredPool = rawVideos.map((v) => {
    const days = Math.max(1, Math.round((now - new Date(v.publishedAt).getTime()) / 86400000));
    return { video: v, days, viewsPerDay: v.viewCount / days };
  });

  // Pool complet jusqu'à 50 vidéos scorées en arrière-plan (permet aux filtres
  // Date de création de la chaîne / 90 jours / 2 ans de toujours piocher dans les 50 meilleures !)
  const fullPool = [...scoredPool]
    .sort((a, b) => b.viewsPerDay - a.viewsPerDay)
    .slice(0, 50);

  // Analyse approfondie (RYD + Commentaires + Gemini IA) sur le Top 14 pour rester ultra-rapide (~4 s)
  const deepSlice = fullPool.slice(0, 14);

  const [channelDates, rydResults, commentsResults] = await Promise.all([
    fetchChannelCreationDates(fullPool.map((x) => x.video.channelId)),
    Promise.all(deepSlice.map((x) => fetchDislikes(x.video.videoId))),
    Promise.all(deepSlice.map((x) => fetchTopComments(x.video.videoId, 6))),
  ]);

  const aiMap = await analyzeVideosWithAi(
    deepSlice.map((x, idx) => ({
      video: x.video,
      comments: commentsResults[idx],
    })),
    targetLang,
    query
  );

  const maxLogVel = Math.max(1, ...fullPool.map((x) => Math.log10(x.viewsPerDay + 1)));

  const results: ViraltorVideoResult[] = fullPool.map((item, idx) => {
    const v = item.video;
    const ryd = idx < deepSlice.length ? rydResults[idx] : null;
    const comments = idx < deepSlice.length ? commentsResults[idx] : [];
    const ai = aiMap.get(v.videoId);

    const logVel = Math.log10(item.viewsPerDay + 1);
    const freshnessBonus = item.days <= 90 ? 12 : item.days <= 365 ? 6 : 0;
    const velocityScore = Math.min(100, Math.round((logVel / maxLogVel) * 88 + freshnessBonus));

    let likeRatioPct: number;
    let likeSource: "ryd" | "engagement";
    let dislikeCount: number | null = null;
    let approvalScore: number;

    if (ryd && ryd.likes + ryd.dislikes > 0) {
      dislikeCount = ryd.dislikes;
      likeRatioPct = Math.round((ryd.likes / (ryd.likes + ryd.dislikes)) * 1000) / 10;
      likeSource = "ryd";
      approvalScore = Math.max(0, Math.min(100, Math.round(((likeRatioPct - 60) / 39) * 100)));
    } else {
      const engRate = v.viewCount > 0 ? (v.likeCount / v.viewCount) * 100 : 0;
      likeRatioPct = Math.min(99.5, Math.round((85 + Math.min(14.5, engRate * 3)) * 10) / 10);
      likeSource = "engagement";
      approvalScore = Math.max(20, Math.min(100, Math.round(engRate * 22)));
    }

    const sentiment: CommentSentiment = ai?.sentiment ?? "unknown";
    const commentVolumeScore = Math.min(40, Math.round(Math.log10(v.commentCount + 1) * 12));
    const sentimentBase =
      sentiment === "positive"
        ? 60
        : sentiment === "mixed"
          ? Math.round(35 + (velocityScore / 100) * 15)
          : sentiment === "negative"
            ? 10
            : 35;
    const engagementScore = Math.min(100, commentVolumeScore + sentimentBase);

    const total = Math.round(
      velocityScore * 0.5 + approvalScore * 0.25 + engagementScore * 0.25
    );

    const channelCreatedAt = channelDates.get(v.channelId) ?? null;
    const channelAgeYears = channelCreatedAt
      ? Math.round(((now - new Date(channelCreatedAt).getTime()) / (365.25 * 86400000)) * 10) / 10
      : null;

    const realLang = (ai?.detectedLang || v.queryLang || "en").toLowerCase().slice(0, 2);
    const translatedTitle = ai?.translatedTitle?.trim() || v.title;
    // Honnête : seuls les résultats réellement analysés/traduits par l'IA
    // (top 14) sont marqués traduits. Les autres gardent le titre original
    // sans badge, et le client les traduit automatiquement à l'affichage
    // quand une langue est sélectionnée.
    const isTranslated =
      translatedTitle.trim().toLowerCase() !== v.title.trim().toLowerCase();

    return {
      videoId: v.videoId,
      url: `https://www.youtube.com/watch?v=${v.videoId}`,
      originalTitle: v.title,
      translatedTitle,
      originalLang: realLang.toUpperCase(),
      isTranslated,
      translatedLang: isTranslated ? targetLang : undefined,
      thumbnailUrl: v.thumbnailUrl,
      publishedAt: v.publishedAt,
      daysSincePublished: item.days,
      durationLabel: v.duration,
      channelId: v.channelId,
      channelTitle: v.channelTitle,
      channelCreatedAt,
      channelAgeYears,
      viewCount: v.viewCount,
      likeCount: v.likeCount,
      dislikeCount,
      commentCount: v.commentCount,
      viewsPerDay: Math.round(item.viewsPerDay),
      likeRatioPct,
      likeSource,
      sentiment,
      sentimentReason: ai?.sentimentReason ?? "—",
      aiSummary: ai?.aiSummary ?? "",
      scores: {
        total,
        velocity: velocityScore,
        approval: approvalScore,
        engagement: engagementScore,
      },
      topCommentsSample: comments.slice(0, 3),
    };
  });

  results.sort((a, b) => b.scores.total - a.scores.total);

  return {
    query,
    targetLang,
    worldwide,
    searchedQueries,
    totalCandidates: rawVideos.length,
    ...(directVideoId ? { directVideoId } : {}),
    results,
    generatedAt: new Date().toISOString(),
  };
}
