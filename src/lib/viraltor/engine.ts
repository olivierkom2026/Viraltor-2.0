import type {
  CommentSentiment,
  ViraltorSearchResponse,
  ViraltorVideoResult,
} from "./types";

const YT_BASE = "https://www.googleapis.com/youtube/v3";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile";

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

function getYouTubeKey(): string {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new Error("YOUTUBE_API_KEY manquante dans .env.local");
  return key;
}

function getGroqKey(): string {
  return process.env.GROQ_API_KEY ?? "";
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

async function callGroqJson<T>(system: string, user: string, fallback: T): Promise<T> {
  const key = getGroqKey();
  if (!key) return fallback;
  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.2,
        max_tokens: 2800,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      cache: "no-store",
    });
    if (!res.ok) return fallback;
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const raw = json.choices?.[0]?.message?.content;
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * 1) Stratégie SANS FRONTIÈRES :
 *    - Passe A : requête globale neutre (sans filtre de langue/pays) pour capter
 *      les plus gros hits mondiaux (quelle que soit la langue : EN, HI, ZH, JA, KO, AR, ES, PT, FR...).
 *    - Passe B : l'IA choisit dynamiquement les 4 langues les PLUS RICHES sur YouTube
 *      pour CE sujet précis (ex: Tech → EN/HI/ZH/ES, Design → EN/JA/KO/FR, Business → EN/ES/PT/FR).
 */
async function buildBorderlessQueries(
  query: string,
  targetLang: string,
  worldwide: boolean
): Promise<{ lang: string; query: string; borderless?: boolean }[]> {
  if (!worldwide) {
    return [{ lang: targetLang, query }];
  }

  const fallback: { lang: string; query: string; borderless?: boolean }[] = [
    { lang: "global", query: `${query} tutorial`, borderless: true },
    { lang: "en", query: `${query} full course guide` },
    { lang: targetLang, query },
    { lang: "es", query: `${query} curso completo` },
  ];

  const parsed = await callGroqJson<{
    englishCore?: string;
    queries?: { lang: string; query: string }[];
  }>(
    `Tu es le stratège de recherche MONDIALE de Viraltor. Pour la requête utilisateur donnée :
1. Donne "englishCore" : la formulation anglaise la plus universelle sur YouTube (ex: "ecommerce full course step by step").
2. Choisis librement les 4 langues mondiales les PLUS RICHES sur YouTube pour CE sujet précis (parmi TOUTES les langues du monde : en, hi, zh, ja, ko, es, pt, de, ar, fr, it, ru, tr, id...) et génère pour chacune une requête idiomatique native de tutoriel/solution.
Réponds STRICTEMENT en JSON : {"englishCore":"...","queries":[{"lang":"en","query":"..."},{"lang":"hi","query":"..."},...]}`,
    `Requête utilisateur: "${query}" (langue utilisateur: ${targetLang})`,
    { englishCore: `${query} full tutorial`, queries: fallback.slice(1) }
  );

  const out: { lang: string; query: string; borderless?: boolean }[] = [
    // Requête 100 % sans frontière (aucun relevanceLanguage, aucun regionCode)
    {
      lang: "global",
      query: parsed.englishCore?.trim() || `${query} tutorial`,
      borderless: true,
    },
  ];

  const dynamic = (parsed.queries ?? []).filter(
    (q) =>
      q &&
      typeof q.lang === "string" &&
      typeof q.query === "string" &&
      q.query.trim().length > 0
  );

  for (const item of dynamic.slice(0, 4)) {
    out.push({ lang: item.lang.toLowerCase().slice(0, 2), query: item.query.trim() });
  }

  // Toujours inclure la requête originale si absente
  if (!out.some((x) => x.query.toLowerCase() === query.toLowerCase())) {
    out.push({ lang: targetLang, query });
  }

  return out.slice(0, 5);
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

/** 2) Recherche YouTube mondiale sans restriction de pays ni de langue imposée */
async function searchYouTubeBorderless(
  queries: { lang: string; query: string; borderless?: boolean }[],
  maxPerQuery = 6
): Promise<RawYtVideo[]> {
  const apiKey = getYouTubeKey();

  const searchBatches = await Promise.all(
    queries.map(async (q) => {
      const params = new URLSearchParams({
        part: "snippet",
        type: "video",
        q: q.query,
        maxResults: String(q.borderless ? maxPerQuery + 3 : maxPerQuery),
        order: "relevance",
        videoEmbeddable: "true",
        key: apiKey,
      });
      // Sur la requête borderless, AUCUN relevanceLanguage → YouTube renvoie toutes les langues du monde !
      if (!q.borderless && q.lang && q.lang !== "global") {
        params.set("relevanceLanguage", q.lang);
      }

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
          queryLang: q.borderless ? "global" : q.lang,
        }));
    })
  );

  const seen = new Map<string, string>();
  for (const batch of searchBatches) {
    for (const item of batch) {
      if (!seen.has(item.videoId)) seen.set(item.videoId, item.queryLang);
    }
  }

  const videoIds = Array.from(seen.keys()).slice(0, 32);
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

  const res = await callGroqJson<{ items?: AiVideoAnalysis[] }>(
    `Tu es le moteur IA mondial de Viraltor. Pour CHAQUE vidéo YouTube fournie (quelle que soit sa langue d'origine dans le monde), réponds STRICTEMENT en JSON {"items":[...]} intégralement en ${langName} :
- videoId: identique à l'entrée
- detectedLang: code ISO 2 lettres réel de la langue du titre original (ex: "en", "fr", "es", "hi", "zh", "ja", "ko", "pt", "de", "ar", "tr", "ru", "it"...)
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
 * Moteur principal Viraltor — recherche mondiale SANS FRONTIÈRES (toutes langues),
 * classement strict par Score Viraltor (50 % vélocité · 25 % likes/dislikes · 25 % commentaires IA).
 */
export async function runViraltorSearch(options: {
  query: string;
  targetLang?: string;
  worldwide?: boolean;
}): Promise<ViraltorSearchResponse> {
  const query = options.query.trim();
  const targetLang = (options.targetLang || "fr").toLowerCase().slice(0, 2);
  const worldwide = options.worldwide !== false;

  const searchedQueries = await buildBorderlessQueries(query, targetLang, worldwide);
  const rawVideos = await searchYouTubeBorderless(searchedQueries, worldwide ? 6 : 12);

  if (rawVideos.length === 0) {
    return {
      query,
      targetLang,
      worldwide,
      searchedQueries: searchedQueries.map((s) => ({ lang: s.lang, query: s.query })),
      totalCandidates: 0,
      results: [],
      generatedAt: new Date().toISOString(),
    };
  }

  const now = Date.now();
  const withVelocity = rawVideos
    .map((v) => {
      const days = Math.max(1, Math.round((now - new Date(v.publishedAt).getTime()) / 86400000));
      return { video: v, days, viewsPerDay: v.viewCount / days };
    })
    .sort((a, b) => b.viewsPerDay - a.viewsPerDay)
    .slice(0, 12);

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
          ? `${v.commentCount.toLocaleString("fr-FR")} commentaires actifs.`
          : "Peu de commentaires pour l'instant."),
      aiSummary:
        ai?.aiSummary ??
        "Solution mondiale sélectionnée pour sa forte vélocité et son approbation.",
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
    searchedQueries: searchedQueries.map((s) => ({ lang: s.lang, query: s.query })),
    totalCandidates: rawVideos.length,
    results,
    generatedAt: new Date().toISOString(),
  };
}
