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
 * POST /api/video-chat
 * Tuteur IA contextuel directement à côté du lecteur vidéo (Viraltor 2.0 SaaS) :
 * répond à n'importe quelle question sur la vidéo dans la langue choisie.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    question?: string;
    title?: string;
    originalTitle?: string;
    aiSummary?: string;
    targetLang?: string;
    topComments?: string[];
  };

  const question = String(body.question ?? "").trim();
  if (!question) {
    return NextResponse.json({ error: "question_required" }, { status: 400 });
  }

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? "Français";
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    return NextResponse.json({
      answer: "Le tuteur IA n'est pas encore configuré sur cet environnement.",
    });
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
        temperature: 0.35,
        max_tokens: 500,
        messages: [
          {
            role: "system",
            content: `Tu es le tuteur IA intégré au lecteur vidéo Viraltor. Réponds de façon claire, pratique et concise (3-5 phrases max) en ${langName} à la question de l'utilisateur à propos de cette vidéo YouTube : "${body.title || body.originalTitle || ""}". Contexte : ${body.aiSummary || ""}. Retours communauté : ${(body.topComments ?? []).slice(0, 3).join(" | ")}`,
          },
          { role: "user", content: question.slice(0, 500) },
        ],
      }),
      cache: "no-store",
    });

    if (!res.ok) throw new Error("Groq error");
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return NextResponse.json({
      answer:
        json.choices?.[0]?.message?.content?.trim() ||
        "Je n'ai pas pu formuler de réponse pour le moment.",
    });
  } catch {
    return NextResponse.json(
      { answer: "Erreur temporaire du tuteur IA. Réessaie dans un instant." },
      { status: 502 }
    );
  }
}
