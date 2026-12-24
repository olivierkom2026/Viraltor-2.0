import { NextRequest, NextResponse } from "next/server";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile";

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
 * dans la langue de l'utilisateur pour la vidéo ouverte dans Viraltor.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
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
  const groqKey = process.env.GROQ_API_KEY;

  const fallback = {
    keyTakeaways: [
      body.aiSummary || "Cette vidéo a été classée parmi les meilleures solutions mondiales par Viraltor.",
      body.sentimentReason || "Les retours de la communauté confirment la pertinence de cette approche.",
      "Active les sous-titres traduits dans le lecteur pour suivre chaque étape en direct.",
    ],
    actionSteps: [
      "Regarde les points clés ci-dessus avant de lancer la vidéo.",
      "Note les outils ou méthodes cités pendant le visionnage.",
      "Applique immédiatement la première étape sur ton propre projet.",
    ],
    voiceScript: `${body.title || "Cette solution"}. ${body.aiSummary || ""} ${body.sentimentReason || ""}`.trim(),
  };

  if (!groqKey) {
    return NextResponse.json(fallback);
  }

  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${groqKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.3,
        max_tokens: 900,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `Tu es le tuteur IA de Viraltor. Génère une fiche d'apprentissage ultra-claire en ${langName} pour accompagner le visionnage d'un tutoriel YouTube. Réponds STRICTEMENT en JSON :
{
  "keyTakeaways": ["3 à 4 points essentiels concrets"],
  "actionSteps": ["3 étapes pratiques pour appliquer la vidéo"],
  "voiceScript": "Un résumé parlé fluide et naturel de 3-4 phrases en ${langName} prêt à être lu à voix haute (sans markdown ni puces)"
}`,
          },
          {
            role: "user",
            content: JSON.stringify({
              query: body.query ?? "",
              title: body.title ?? "",
              originalTitle: body.originalTitle ?? "",
              channelTitle: body.channelTitle ?? "",
              summary: body.aiSummary ?? "",
              communityFeedback: body.sentimentReason ?? "",
              comments: (body.topComments ?? []).slice(0, 3),
            }),
          },
        ],
      }),
      cache: "no-store",
    });

    if (!res.ok) return NextResponse.json(fallback);
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const raw = json.choices?.[0]?.message?.content;
    if (!raw) return NextResponse.json(fallback);
    const parsed = JSON.parse(raw);
    return NextResponse.json({
      keyTakeaways: Array.isArray(parsed.keyTakeaways) ? parsed.keyTakeaways : fallback.keyTakeaways,
      actionSteps: Array.isArray(parsed.actionSteps) ? parsed.actionSteps : fallback.actionSteps,
      voiceScript: typeof parsed.voiceScript === "string" && parsed.voiceScript.trim()
        ? parsed.voiceScript
        : fallback.voiceScript,
    });
  } catch {
    return NextResponse.json(fallback);
  }
}
