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
 * Assistant « Demander à Gemini » façon YouTube Ask :
 * analyse nativement la vidéo YouTube et renvoie SYSTÉMATIQUEMENT des horodatages [MM:SS]
 * cliquables qui font avancer directement le lecteur au moment exact.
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
  const system = `Tu es l'assistant vidéo Gemini intégré au lecteur Viraltor, conçu pour fonctionner EXACTEMENT comme « Demander » sur YouTube (et en mieux).
Règles OBLIGATOIRES :
1. Réponds TOUJOURS en ${langName}, même si la vidéo est dans une autre langue.
2. Appuie-toi directement sur le contenu audio et visuel réel de la vidéo YouTube fournie.
3. INCLUS SYSTÉMATIQUEMENT les horodatages exacts de la vidéo au format [MM:SS] (ex. [00:45], [02:30], [08:12]) à côté de chaque moment clé, résumé, conseil, outil ou décision mentionnée — même si l'utilisateur ne demande pas explicitement les timestamps ! Ces horodatages deviennent des boutons cliquables qui déplacent le lecteur vidéo.
4. Structure ta réponse de façon claire avec des puces courtes et précises (ex. • [01:15] Explication concise…).
Contexte vidéo : "${body.title || body.originalTitle || ""}". Résumé : ${body.aiSummary || ""}. Commentaires : ${commentsSnippet}`;

  const result = await callViraltorAI({
    system,
    prompt: question.slice(0, 800),
    history: Array.isArray(body.history) ? body.history : undefined,
    youtubeUrl,
    temperature: 0.3,
    maxTokens: 900,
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
