import { NextRequest, NextResponse } from "next/server";
import { callViraltorAI } from "@/lib/viraltor/ai";

export const maxDuration = 60;

const LANG_NAMES: Record<string, string> = {
  fr: "Français",
  en: "English",
  es: "Español",
  pt: "Português",
  de: "Deutsch",
  it: "Italiano",
  ar: "العربية",
  hi: "हिन्दी",
  zh: "中文",
  ja: "日本語",
  ko: "한국어",
  tr: "Türkçe",
};

/**
 * POST /api/video-chat
 * Assistant « Demander à Gemini » intégré directement au lecteur vidéo Viraltor 2.0 :
 * Gemini analyse nativement la vidéo YouTube (audio + contenu) et répond dans la langue choisie.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    question?: string;
    videoId?: string;
    title?: string;
    originalTitle?: string;
    aiSummary?: string;
    targetLang?: string;
    topComments?: string[];
    history?: { role: "user" | "assistant"; content: string }[];
  };

  const question = String(body.question ?? "").trim();
  if (!question) {
    return NextResponse.json({ error: "question_required" }, { status: 400 });
  }

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? "Français";
  const videoId = String(body.videoId ?? "").trim();
  const youtubeUrl =
    videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)
      ? `https://www.youtube.com/watch?v=${videoId}`
      : undefined;

  const commentsSnippet = (body.topComments ?? []).slice(0, 4).join(" | ");
  const system = `Tu es l'assistant IA Gemini intégré au lecteur vidéo Viraltor (façon « Demander » sur YouTube).
Règles strictes :
- Réponds TOUJOURS en ${langName}, même si la vidéo est dans une autre langue.
- Appuie-toi en priorité sur le contenu réel de la vidéo YouTube fournie (et les commentaires si pertinents).
- Sois précis, concret, structuré et actionnable (4 à 6 phrases ou quelques puces courtes, pas de blabla).
- Si l'utilisateur demande des outils, étapes ou secrets mentionnés dans la vidéo, cite-les clairement.
Contexte vidéo : "${body.title || body.originalTitle || ""}". Résumé : ${body.aiSummary || ""}. Retours communauté : ${commentsSnippet}`;

  const result = await callViraltorAI({
    system,
    prompt: question.slice(0, 600),
    history: Array.isArray(body.history) ? body.history : undefined,
    youtubeUrl,
    temperature: 0.35,
    maxTokens: 650,
  });

  if (!result) {
    return NextResponse.json(
      {
        answer:
          "L'assistant Gemini est temporairement indisponible. Réessaie dans un instant.",
        provider: "fallback",
        model: "none",
        watchedVideo: false,
      },
      { status: 502 }
    );
  }

  return NextResponse.json({
    answer: result.text,
    provider: result.provider,
    model: result.model,
    watchedVideo: result.watchedVideo,
  });
}
