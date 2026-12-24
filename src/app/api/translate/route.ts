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

type ItemToTranslate = {
  videoId: string;
  originalTitle: string;
  aiSummary: string;
  sentimentReason: string;
};

/**
 * POST /api/translate
 * Traduit instantanément les résultats déjà affichés (titres, résumés IA,
 * raisons de sentiment) dès que l'utilisateur change de langue — sans
 * relancer de requête YouTube API.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    targetLang?: string;
    items?: ItemToTranslate[];
  };

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? targetLang;
  const items = Array.isArray(body.items) ? body.items.slice(0, 15) : [];

  if (items.length === 0) {
    return NextResponse.json({ items: [] });
  }

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    return NextResponse.json({
      items: items.map((i) => ({
        videoId: i.videoId,
        translatedTitle: i.originalTitle,
        aiSummary: i.aiSummary,
        sentimentReason: i.sentimentReason,
      })),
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
        temperature: 0.15,
        max_tokens: 2400,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: `Tu es un traducteur professionnel multilingue pour Viraltor. Traduis TOUS les champs (translatedTitle, aiSummary, sentimentReason) de chaque élément en ${langName} de façon naturelle, claire et fidèle. Même si le texte d'origine est dans une autre langue, la sortie DOIT être 100 % en ${langName}. Réponds STRICTEMENT en JSON : {"items":[{"videoId":"...","translatedTitle":"...","aiSummary":"...","sentimentReason":"..."}]}`,
          },
          {
            role: "user",
            content: JSON.stringify(items),
          },
        ],
      }),
      cache: "no-store",
    });

    if (!res.ok) {
      throw new Error(`Groq translate failed (${res.status})`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const raw = json.choices?.[0]?.message?.content;
    if (!raw) throw new Error("Empty translation");
    const parsed = JSON.parse(raw) as {
      items?: {
        videoId: string;
        translatedTitle: string;
        aiSummary: string;
        sentimentReason: string;
      }[];
    };
    return NextResponse.json({ items: parsed.items ?? [] });
  } catch (e) {
    console.error("[viraltor/translate] error:", e);
    return NextResponse.json(
      { error: "translate_failed", items: [] },
      { status: 502 }
    );
  }
}
