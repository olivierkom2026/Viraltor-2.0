export type CommentSentiment = "positive" | "mixed" | "negative" | "unknown";

export type ViraltorVideoResult = {
  videoId: string;
  url: string;
  originalTitle: string;
  translatedTitle: string;
  originalLang: string;
  isTranslated: boolean;
  /** Langue dans laquelle translatedTitle/aiSummary sont réellement écrits. */
  translatedLang?: string;
  thumbnailUrl: string;
  publishedAt: string;
  daysSincePublished: number;
  durationLabel: string;
  channelId: string;
  channelTitle: string;
  channelCreatedAt: string | null;
  channelAgeYears: number | null;
  // Métriques brutes
  viewCount: number;
  likeCount: number;
  dislikeCount: number | null;
  commentCount: number;
  // 3 critères de scoring Viraltor
  viewsPerDay: number;
  likeRatioPct: number; // % de likes vs (likes + dislikes) ou estimation engagement
  likeSource: "ryd" | "engagement";
  sentiment: CommentSentiment;
  sentimentReason: string;
  aiSummary: string;
  // Scores détaillés (0–100)
  scores: {
    total: number;       // Score Viraltor global (0–100)
    velocity: number;    // Critère 3 : Vues / Période (50 %)
    approval: number;    // Critère 1 : Likes / Dislikes (25 %)
    engagement: number;  // Critère 2 : Commentaires + Sentiment IA (25 %)
  };
  topCommentsSample: string[];
};

export type ViraltorSearchResponse = {
  query: string;
  targetLang: string;
  worldwide: boolean;
  searchedQueries: { lang: string; query: string }[];
  totalCandidates: number;
  /** Présent uniquement quand la saisie était un lien YouTube : la vidéo
   *  exacte demandée, à ouvrir directement. Absent pour une recherche
   *  texte, dont le principe reste strictement inchangé. */
  directVideoId?: string;
  results: ViraltorVideoResult[];
  generatedAt: string;
};
