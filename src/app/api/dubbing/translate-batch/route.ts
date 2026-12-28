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
 * POST /api/dubbing/translate-batch
 * Traduit proprement un lot de 8 blocs horodatés (~2 minutes de vidéo) en langue parlée naturelle,
 * calibrée sur la durée exacte de chaque bloc, sans aucune répétition.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    batch?: { startSec: number; endSec: number; text: string }[];
    targetLang?: string;
    primaryGender?: "male" | "female";
    ageGroup?: "child" | "young_adult" | "adult" | "senior";
  };

  const batch = Array.isArray(body.batch) ? body.batch : [];
  if (batch.length === 0) {
    return NextResponse.json({ segments: [] });
  }

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? "Français";
  const gender = body.primaryGender === "female" ? "female" : "male";
  const ageGroup = body.ageGroup || "adult";

  const ai = await callViraltorAI({
    system: `Tu es un traducteur de doublage studio professionnel.
Traduis fidèlement chaque bloc horodaté ci-dessous en ${langName} parlé 100 % naturel et fluide.
Règles strictes :
- Garde EXACTEMENT le même nombre de blocs et les mêmes startSec / endSec.
- Calibre chaque traduction à la durée (endSec - startSec) : environ 2,3 mots par seconde.
- NE RÉPÈTE JAMAIS une phrase déjà dite dans le bloc précédent.
- REGISTRE CONSTANT : un seul registre d'adresse pour tous les blocs et toute la vidéo (par défaut vouvoiement « vous » face au public ; tutoiement « tu » seulement si l'original tutoie explicitement). Interdit d'alterner tu/vous entre blocs. Même règle pour es usted/tú, de Sie/du, pt você/tu, it Lei/tu.
- NOMS PROPRES : jamais traduits ni francisés (ex. « Ip Man », « National Enquirer » restent tels quels), écrits pour être prononcés au plus près de l'original.
- Pas de markdown, pas de guillemets superflus.
Réponds STRICTEMENT en JSON : {"segments":[{"startSec":0,"endSec":15,"text":"..."}]}`,
    prompt: JSON.stringify(batch),
    jsonMode: true,
    temperature: 0.2,
    maxTokens: 2400,
  });

  if (ai?.text) {
    try {
      const cleaned = ai.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned) as {
        segments?: { startSec: number; endSec: number; text: string }[];
      };
      const out = (parsed.segments ?? [])
        .filter((s) => typeof s.text === "string" && s.text.trim().length > 0)
        .map((s, i) => ({
          startSec: typeof s.startSec === "number" ? s.startSec : batch[i]?.startSec ?? 0,
          endSec: typeof s.endSec === "number" ? s.endSec : batch[i]?.endSec ?? 15,
          text: s.text.trim(),
          gender,
          ageGroup,
        }));
      if (out.length > 0) {
        return NextResponse.json({ segments: out });
      }
    } catch {
      // fallback ci-dessous
    }
  }

  return NextResponse.json({
    segments: batch.map((b) => ({
      ...b,
      gender,
      ageGroup,
    })),
  });
}
