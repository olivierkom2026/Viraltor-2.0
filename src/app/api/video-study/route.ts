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
 * POST /api/video-study
 * Génère une fiche de cours structurée + un script audio de synthèse/doublage
 * dans la langue de l'utilisateur via Gemini (analyse directe de la vidéo YouTube) + fallback Groq.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    videoId?: string;
    title?: string;
    originalTitle?: string;
    channelTitle?: string;
    aiSummary?: string;
    sentimentReason?: string;
    targetLang?: string;
    query?: string;
    topComments?: string[];
  };

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? "Français";
  const videoId = String(body.videoId ?? "").trim();
  const youtubeUrl =
    videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)
      ? `https://www.youtube.com/watch?v=${videoId}`
      : undefined;

  // Fallback localisé, sans réinjecter résumé/raison dans une autre
  // langue (retest 28/12 : points clés ES affichés avec interface FR).
  const FALLBACKS: Record<string, { takeaways: string[]; steps: string[]; voice: string }> = {
    fr: {
      takeaways: [
        "Cette vidéo a été classée parmi les meilleures solutions mondiales par Viraltor.",
        "Les retours de la communauté confirment la pertinence de cette approche.",
        "Active le doublage dans le lecteur pour suivre chaque étape en direct.",
      ],
      steps: [
        "Regarde les points clés ci-dessus avant de lancer la vidéo.",
        "Note les outils ou méthodes cités pendant le visionnage.",
        "Applique immédiatement la première étape sur ton propre projet.",
      ],
      voice: "Voici une solution classée parmi les meilleures par Viraltor. Active le doublage pour la suivre dans ta langue.",
    },
    es: {
      takeaways: [
        "Este video fue clasificado entre las mejores soluciones mundiales por Viraltor.",
        "Los comentarios de la comunidad confirman la pertinencia de este enfoque.",
        "Activa el doblaje en el reproductor para seguir cada paso en directo.",
      ],
      steps: [
        "Revisa los puntos clave anteriores antes de reproducir el video.",
        "Anota las herramientas o métodos mencionados durante la visualización.",
        "Aplica de inmediato el primer paso en tu propio proyecto.",
      ],
      voice: "Esta es una solución clasificada entre las mejores por Viraltor. Activa el doblaje para seguirla en tu idioma.",
    },
    en: {
      takeaways: [
        "This video was ranked among the best worldwide solutions by Viraltor.",
        "Community feedback confirms this approach is relevant.",
        "Turn on dubbing in the player to follow every step live.",
      ],
      steps: [
        "Review the key takeaways above before playing the video.",
        "Note the tools or methods mentioned while watching.",
        "Apply the first step to your own project right away.",
      ],
      voice: "Here is a solution ranked among the best by Viraltor. Turn on dubbing to follow it in your language.",
    },
  };
  const fb = FALLBACKS[targetLang] ?? FALLBACKS.en;
  const fallback = {
    keyTakeaways: fb.takeaways,
    actionSteps: fb.steps,
    voiceScript: fb.voice,
    provider: "fallback",
    watchedVideo: false,
  };

  const system = `Tu es le tuteur IA Gemini de Viraltor. Analyse la vidéo YouTube fournie et génère une fiche d'apprentissage ultra-claire en ${langName} (même si la vidéo est dans une autre langue).
Réponds STRICTEMENT en JSON valide :
{
  "keyTakeaways": ["3 à 4 points essentiels concrets tirés de la vidéo"],
  "actionSteps": ["3 étapes pratiques et actionnables pour appliquer la méthode"],
  "voiceScript": "Un résumé parlé fluide et naturel de 3 à 4 phrases COMPLÈTES en ${langName} prêt à être lu à voix haute (sans markdown ni puces, ne termine JAMAIS par des points de suspension)"
}`;

  const prompt = JSON.stringify({
    query: body.query ?? "",
    title: body.title ?? "",
    originalTitle: body.originalTitle ?? "",
    channelTitle: body.channelTitle ?? "",
    summary: body.aiSummary ?? "",
    communityFeedback: body.sentimentReason ?? "",
    comments: (body.topComments ?? []).slice(0, 3),
  });

  const ai = await callViraltorAI({
    system,
    prompt,
    youtubeUrl,
    jsonMode: true,
    temperature: 0.3,
    maxTokens: 1600,
  });

  if (!ai) return NextResponse.json(fallback);

  try {
    const cleaned = ai.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned);
    return NextResponse.json({
      keyTakeaways: Array.isArray(parsed.keyTakeaways)
        ? parsed.keyTakeaways
        : fallback.keyTakeaways,
      actionSteps: Array.isArray(parsed.actionSteps)
        ? parsed.actionSteps
        : fallback.actionSteps,
      voiceScript:
        typeof parsed.voiceScript === "string" && parsed.voiceScript.trim()
          ? parsed.voiceScript.replace(/\s*(\.\.\.|…)\s*$/, ".")
          : fallback.voiceScript,
      provider: ai.provider,
      model: ai.model,
      watchedVideo: ai.watchedVideo,
    });
  } catch {
    return NextResponse.json(fallback);
  }
}
