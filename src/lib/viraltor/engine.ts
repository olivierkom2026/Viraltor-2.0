import type {
  CommentSentiment,
  ViraltorSearchResponse,
  ViraltorVideoResult,
} from "./types";

const YT_BASE = "https://www.googleapis.com/youtube/v3";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile";

export const SUPPORTED_LANGS = [
  { code: "fr", label: "Français", native: "Français" },
  { code: "en", label: "English", native: "English" },
  { code: "es", label: "Español", native: "Español" },
  { code: "de", label: "Deutsch", native: "Deutsch" },
  { code: "pt", label: "Português", native: "Português" },
  { code: "ar", label: "العربية", native: "العربية" },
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
        max_tokens: 2600,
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
 * 1) Expansion MONDIALE multilingue IA :
 *    Génère 5 requêtes YouTube idiomatiques dans les plus grands bassins
 *    mondiaux (Anglais US/UK en priorité, langue de l'utilisateur, Espagnol,
 *    Portugais, Allemand) pour ne jamais rester enfermé dans un seul pays.
 */
async function expandQueriesMultilingual(
  query: string,
  targetLang: string,
  worldwide: boolean
): Promise<{ lang: string; query: string }[]> {
  if (!worldwide) {
    return [{ lang: targetLang, query }];
  }

  // Anglais toujours en #1 (plus grand vivier mondial US/UK/Global) + langue user + ES + PT + DE
  const langsToQuery = Array.from(
    new Set(["en", targetLang, "es", "pt", "de"])
  ).slice(0, 5);

  const fallback = [
    { lang: "en", query: `${query} full tutorial guide` },
    { lang: targetLang, query },
    { lang: "es", query: `${query} tutorial completo` },
  ];

  const parsed = await callGroqJson<{
    queries?: { lang: string; query: string }[];
  }>(
    `Tu es un moteur de recherche YouTube MONDIAL. Traduis et adapte la requête utilisateur en une requête YouTube idiomatique et naturelle (orientée meilleur tutoriel, cours, stratégie ou solution concrète) dans CHACUNE des langues demandées.
IMPORTANT : chaque requête DOIT utiliser des mots natifs de la langue cible (par ex. en anglais ajoute "full course" ou "step by step guide", en espagnol "curso completo", en portugais "passo a passo", en allemand "anleitung tutorial") pour que YouTube renvoie de VRAIES chaînes de ce pays/langue et pas toujours du français.
Réponds STRICTEMENT en JSON : {"queries":[{"lang":"en","query":"..."},...]}`,
    `Requête originale: "${query}"\nLangues demandées: ${langsToQuery.join(", ")}`,
    { queries: fallback }
  );

  const list = (parsed.queries ?? []).filter(
    (q) =>
      q &&
      typeof q.lang === "string" &&
      typeof q.query === "string" &&
      q.query.trim().length > 0
  );
  if (list.length === 0) return fallback;

  return list.slice(0, 5);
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

/** 2) Recherche YouTube Data API v3 mondiale (sans restriction de pays) + stats complètes */
async function searchYouTubeMulti(
  queries: { lang: string; query: string }[],
  maxPerLang = 6
): Promise<RawYtVideo[]> {
  const apiKey = getYouTubeKey();

  const searchBatches = await Promise.all(
    queries.map(async (q) => {
      const params = new URLSearchParams({
        part: "snippet",
        type: "video",
        q: q.query,
        maxResults: String(maxPerLang),
        order: "relevance",
        relevanceLanguage: q.lang,
        videoEmbeddable: "true",
        key: apiKey,
      });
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
        .map((videoId) => ({ videoId, queryLang: q.lang }));
    })
  );

  // Déduplication par videoId en préservant la diversité linguistique
  const seen = new Map<string, string>();
  for (const batch of searchBatches) {
    for (const item of batch) {
      if (!seen.has(item.videoId)) seen.set(item.videoId, item.queryLang);
    }
  }

  const videoIds = Array.from(seen.keys()).slice(0, 28);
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

  return (vJson.items ?? []).map((v) => ({
    videoId: v.id,
    queryLang: (
      v.snippet?.defaultAudioLanguage?.slice(0, 2) ||
      v.snippet?.defaultLanguage?.slice(0, 2) ||
      seen.get(v.id) ||
      "en"
    ).toLowerCase(),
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
  }));
}

/** 3) Dates de création des chaînes (Critère 4 optionnel post-recherche) */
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

/** 4) Dislikes via Return YouTube Dislike (timeout rapide 2.5s) */
async function fetchDislikes(videoId: string): Promise<{ likes: number; dislikes: number } | null> {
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

/** 5) Top commentaires réels pour analyse de sentiment IA (Critère 2) */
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
  translatedTitle: string;
  sentiment: CommentSentiment;
  sentimentReason: string;
  aiSummary: string;
};

/** 6) Passe IA unique Groq : traduction complète en targetLang + sentiment commentaires + résumé */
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
    description: video.description.slice(0, 200),
    comments: comments.slice(0, 5),
  }));

  const res = await callGroqJson<{ items?: AiVideoAnalysis[] }>(
    `Tu es le moteur IA mondial de Viraltor. Pour CHAQUE vidéo YouTube fournie (qu'elle soit en anglais, français, espagnol, portugais, allemand, chinois, etc.), réponds STRICTEMENT en JSON {"items":[...]} intégralement dans la langue cible (${langName}) :
- videoId: identique à l'entrée
- translatedTitle: titre traduit naturellement en ${langName} (OBLIGATOIREMENT en ${langName} !)
- sentiment: "positive" (retours très positifs/utiles), "mixed" (avis partagés), "negative" (critiques/obsolète/décevant), ou "unknown" (pas assez de commentaires)
- sentimentReason: 1 phrase courte en ${langName} résumant ce que disent les commentaires
- aiSummary: 1 à 2 phrases concises en ${langName} expliquant la valeur de cette solution pour "${userQuery}"`,
    JSON.stringify(payload),
    { items: [] }
  );

  for (const item of res.items ?? []) {
    if (item?.videoId) map.set(item.videoId, item);
  }
  return map;
}

/**
 * Moteur principal Viraltor — recherche mondiale multi-langues,
 * retourne les 12 meilleures solutions classées par Score Viraltor (0–100).
 */
export async function runViraltorSearch(options: {
  query: string;
  targetLang?: string;
  worldwide?: boolean;
}): Promise<ViraltorSearchResponse> {
  const query = options.query.trim();
  const targetLang = (options.targetLang || "fr").toLowerCase().slice(0, 2);
  const worldwide = options.worldwide !== false;

  // Étape 1 : expansion mondiale (5 langues si worldwide)
  const searchedQueries = await expandQueriesMultilingual(query, targetLang, worldwide);

  // Étape 2 : récupération des candidats YouTube mondiaux
  const rawVideos = await searchYouTubeMulti(searchedQueries, worldwide ? 6 : 12);
  if (rawVideos.length === 0) {
    return {
      query,
      targetLang,
      worldwide,
      searchedQueries,
      totalCandidates: 0,
      results: [],
      generatedAt: new Date().toISOString(),
    };
  }

  // Pré-tri par vélocité brute (vues/jour) sur tout le bassin mondial → top 12
  const now = Date.now();
  const withVelocity = rawVideos
    .map((v) => {
      const days = Math.max(1, Math.round((now - new Date(v.publishedAt).getTime()) / 86400000));
      return { video: v, days, viewsPerDay: v.viewCount / days };
    })
    .sort((a, b) => b.viewsPerDay - a.viewsPerDay)
    .slice(0, 12);

  // Étape 3 : appels parallèles (dates de création des chaînes + RYD dislikes + top commentaires)
  const [channelDates, rydResults, commentsResults] = await Promise.all([
    fetchChannelCreationDates(withVelocity.map((x) => x.video.channelId)),
    Promise.all(withVelocity.map((x) => fetchDislikes(x.video.videoId))),
    Promise.all(withVelocity.map((x) => fetchTopComments(x.video.videoId, 6))),
  ]);

  // Étape 4 : passe IA Groq (traduction complète en targetLang + sentiment + résumé)
  const aiMap = await analyzeVideosWithAi(
    withVelocity.map((x, idx) => ({
      video: x.video,
      comments: commentsResults[idx],
    })),
    targetLang,
    query
  );

  const maxLogVel = Math.max(
    1,
    ...withVelocity.map((x) => Math.log10(x.viewsPerDay + 1))
  );

  const results: ViraltorVideoResult[] = withVelocity.map((item, idx) => {
    const v = item.video;
    const ryd = rydResults[idx];
    const comments = commentsResults[idx];
    const ai = aiMap.get(v.videoId);

    // Critère 3 (50 %) : Rapport Vues / Période + bonus fraîcheur
    const logVel = Math.log10(item.viewsPerDay + 1);
    const freshnessBonus = item.days <= 90 ? 12 : item.days <= 365 ? 6 : 0;
    const velocityScore = Math.min(100, Math.round((logVel / maxLogVel) * 88 + freshnessBonus));

    // Critère 1 (25 %) : Ratio Likes / Dislikes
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

    // Critère 2 (25 %) : Volume + Sentiment IA des commentaires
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

    const translatedTitle = ai?.translatedTitle?.trim() || v.title;
    const isTranslated =
      v.queryLang.toLowerCase() !== targetLang ||
      translatedTitle.toLowerCase() !== v.title.toLowerCase();

    return {
      videoId: v.videoId,
      url: `https://www.youtube.com/watch?v=${v.videoId}`,
      originalTitle: v.title,
      translatedTitle,
      originalLang: v.queryLang.toUpperCase(),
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
    searchedQueries,
    totalCandidates: rawVideos.length,
    results,
    generatedAt: new Date().toISOString(),
  };
}
