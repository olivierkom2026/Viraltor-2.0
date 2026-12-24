import type {
  CommentSentiment,
  ViraltorSearchResponse,
  ViraltorVideoResult,
} from "./types";
import { callViraltorAI } from "./ai";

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

const ALL_LANG_CODES = SUPPORTED_LANGS.map((l) => l.code);

// Cache mémoire 10 minutes pour accélérer les recherches répétées et préserver le quota YouTube
const SEARCH_CACHE = new Map<string, { expiresAt: number; data: ViraltorSearchResponse }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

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
};

/**
 * 1) Traduction automatique de la requête utilisateur dans TOUTES les 12 langues
 *    prises en charge par Viraltor (fr, en, es, pt, de, it, ar, hi, zh, ja, ko, tr)
 *    en 1 seul appel Gemini ultra-rapide, pour scanner le monde entier en parallèle.
 */
async function buildAllLanguageQueries(
  query: string,
  targetLang: string,
  worldwide: boolean
): Promise<SearchQuerySpec[]> {
  if (!worldwide) {
    return [{ lang: targetLang, query }];
  }

  const parsed = await callAiJson<{ translations?: Record<string, string> }>(
    `Tu es le traducteur de recherche YouTube MONDIALE de Viraltor.
Pour la requête utilisateur donnée, génère la formulation YouTube la plus naturelle, idiomatique et efficace (3 à 7 mots, style recherche YouTube de tutoriel/solution) dans CHACUNE des 12 langues suivantes :
fr, en, es, pt, de, it, ar, hi, zh, ja, ko, tr.
Réponds STRICTEMENT en JSON :
{"translations":{"en":"...","fr":"...","es":"...","pt":"...","de":"...","it":"...","ar":"...","hi":"...","zh":"...","ja":"...","ko":"...","tr":"..."}}`,
    `Requête utilisateur : "${query}"`,
    { translations: {} }
  );

  const translations = parsed.translations ?? {};
  const specs: SearchQuerySpec[] = [];
  const seenQueryKeys = new Set<string>();

  for (const code of ALL_LANG_CODES) {
    const translated = typeof translations[code] === "string" ? translations[code].trim() : "";
    if (translated.length >= 2) {
      const key = `${code}:${translated.toLowerCase()}`;
      if (!seenQueryKeys.has(key)) {
        seenQueryKeys.add(key);
        specs.push({ lang: code, query: translated });
      }
    }
  }

  // Si l'IA n'a pas renvoyé la langue utilisateur ou en cas de fallback, inclure la requête d'origine
  if (!specs.some((s) => s.lang === targetLang)) {
    specs.push({ lang: targetLang, query });
  }

  // Ajouter une passe fraîcheur mondiale en anglais (publiées dans les 12 derniers mois)
  // pour garantir des pépites très récentes & précurseurs mondiaux !
  const enQuery = specs.find((s) => s.lang === "en")?.query || query;
  specs.push({ lang: "en", query: enQuery, recentOnly: true });

  return specs;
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

/** 2) Recherche YouTube EN PARALLÈLE sur toutes les langues prises en charge */
async function searchYouTubeAllLanguages(
  queries: SearchQuerySpec[],
  maxPerQuery = 5
): Promise<RawYtVideo[]> {
  const apiKey = getYouTubeKey();
  const oneYearAgoIso = new Date(Date.now() - 365 * 86400000).toISOString();

  const searchBatches = await Promise.all(
    queries.map(async (q) => {
      const params = new URLSearchParams({
        part: "snippet",
        type: "video",
        q: q.query,
        maxResults: String(q.recentOnly ? 6 : maxPerQuery),
        order: "relevance",
        videoEmbeddable: "true",
        key: apiKey,
      });
      if (q.lang && q.lang !== "global") {
        params.set("relevanceLanguage", q.lang);
      }
      if (q.recentOnly) {
        params.set("publishedAfter", oneYearAgoIso);
      }

      try {
        const res = await fetch(`${YT_BASE}/search?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return [];
        const json = (await res.json()) as {
          items?: { id?: { videoId?: string } }[];
        };
        return (json.items ?? [])
          .map((it) => it.id?.videoId)
          .filter((id): id is string => Boolean(id))
          .map((videoId) => ({
            videoId,
            queryLang: q.lang,
          }));
      } catch {
        return [];
      }
    })
  );

  // Déduplication globale entre toutes les langues (jusqu'à 50 vidéos = 1 seul appel videos.list)
  const seen = new Map<string, string>();
  for (const batch of searchBatches) {
    for (const item of batch) {
      if (!seen.has(item.videoId)) seen.set(item.videoId, item.queryLang);
    }
  }

  const videoIds = Array.from(seen.keys()).slice(0, 50);
  if (videoIds.length === 0) return [];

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
      channelTitle: v.snippet?.channelTitle ?? "Chaîne YouTube",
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
  const timer = setTimeout(() => controller.abort(), 2500);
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
 * Moteur principal Viraltor — recherche mondiale EN PARALLÈLE dans toutes les 12 langues
 * prises en charge, puis comparaison et classement strict par Score Viraltor
 * (50 % vélocité · 25 % likes/dislikes · 25 % commentaires + sentiment IA).
 */
export async function runViraltorSearch(options: {
  query: string;
  targetLang?: string;
  worldwide?: boolean;
}): Promise<ViraltorSearchResponse> {
  const query = options.query.trim();
  const targetLang = (options.targetLang || "fr").toLowerCase().slice(0, 2);
  const worldwide = options.worldwide !== false;

  const cacheKey = `${query.toLowerCase()}|${targetLang}|${worldwide ? "1" : "0"}`;
  const cached = SEARCH_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const searchedQueries = await buildAllLanguageQueries(query, targetLang, worldwide);
  const rawVideos = await searchYouTubeAllLanguages(searchedQueries, worldwide ? 4 : 12);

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

  const now = Date.now();
  const scoredPool = rawVideos.map((v) => {
    const days = Math.max(1, Math.round((now - new Date(v.publishedAt).getTime()) / 86400000));
    return { video: v, days, viewsPerDay: v.viewCount / days };
  });

  // Pool final de 15 vidéos : Top 11 par vélocité mondiale + jusqu'à 4 pépites récentes (< 365 j)
  const byVelocity = [...scoredPool].sort((a, b) => b.viewsPerDay - a.viewsPerDay);
  const topGlobal = byVelocity.slice(0, 11);
  const chosenIds = new Set(topGlobal.map((x) => x.video.videoId));
  const topRecent = byVelocity
    .filter((x) => x.days <= 365 && !chosenIds.has(x.video.videoId))
    .slice(0, 4);
  const withVelocity = [...topGlobal, ...topRecent];

  const [channelDates, rydResults, commentsResults] = await Promise.all([
    fetchChannelCreationDates(withVelocity.map((x) => x.video.channelId)),
    Promise.all(withVelocity.map((x) => fetchDislikes(x.video.videoId))),
    Promise.all(withVelocity.map((x) => fetchTopComments(x.video.videoId, 6))),
  ]);

  const aiMap = await analyzeVideosWithAi(
    withVelocity.map((x, idx) => ({
      video: x.video,
      comments: commentsResults[idx],
    })),
    targetLang,
    query
  );

  const maxLogVel = Math.max(1, ...withVelocity.map((x) => Math.log10(x.viewsPerDay + 1)));

  const results: ViraltorVideoResult[] = withVelocity.map((item, idx) => {
    const v = item.video;
    const ryd = rydResults[idx];
    const comments = commentsResults[idx];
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
    const isTranslated =
      realLang !== targetLang ||
      translatedTitle.toLowerCase() !== v.title.toLowerCase();

    return {
      videoId: v.videoId,
      url: `https://www.youtube.com/watch?v=${v.videoId}`,
      originalTitle: v.title,
      translatedTitle,
      originalLang: realLang.toUpperCase(),
      isTranslated,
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
      sentimentReason:
        ai?.sentimentReason ??
        (v.commentCount > 0
          ? `${v.commentCount.toLocaleString("fr-FR")} commentaires`
          : "—"),
      aiSummary:
        ai?.aiSummary ?? v.title,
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

  const response: ViraltorSearchResponse = {
    query,
    targetLang,
    worldwide,
    searchedQueries: searchedQueries
      .filter((s) => !s.recentOnly)
      .map((s) => ({ lang: s.lang, query: s.query })),
    totalCandidates: rawVideos.length,
    results,
    generatedAt: new Date().toISOString(),
  };

  SEARCH_CACHE.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: response });
  if (SEARCH_CACHE.size > 40) {
    const oldestKey = SEARCH_CACHE.keys().next().value;
    if (oldestKey) SEARCH_CACHE.delete(oldestKey);
  }

  return response;
}
