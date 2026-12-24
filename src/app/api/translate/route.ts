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

type ItemToTranslate = {
  videoId: string;
  originalTitle: string;
  aiSummary: string;
  sentimentReason: string;
};

/**
 * POST /api/translate
 * Traduit instantanément les titres, résumés IA et avis communauté des résultats
 * affichés via Gemini (avec fallback Groq) dès que l'utilisateur change de langue.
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

  const ai = await callViraltorAI({
    system: `Tu es un traducteur professionnel multilingue pour Viraltor. Traduis OBLIGATOIREMENT les champs (translatedTitle, aiSummary, sentimentReason) de CHAQUE élément en ${langName}, de façon naturelle, fluide et fidèle. Même si le texte d'origine est dans une autre langue, la sortie DOIT être 100 % en ${langName}.
Réponds STRICTEMENT en JSON valide :
{"items":[{"videoId":"...","translatedTitle":"...","aiSummary":"...","sentimentReason":"..."}]}`,
    prompt: JSON.stringify(items),
    jsonMode: true,
    temperature: 0.15,
    maxTokens: 2800,
  });

  if (!ai?.text) {
    return NextResponse.json(
      { error: "translate_failed", items: [] },
      { status: 502 }
    );
  }

  try {
    const cleaned = ai.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned) as {
      items?: {
        videoId: string;
        translatedTitle: string;
        aiSummary: string;
        sentimentReason: string;
      }[];
    };
    return NextResponse.json({
      items: parsed.items ?? [],
      provider: ai.provider,
    });
  } catch {
    return NextResponse.json(
      { error: "translate_parse_failed", items: [] },
      { status: 502 }
    );
  }
}
