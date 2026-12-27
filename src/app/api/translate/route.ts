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

type TranslatedItem = {
  videoId: string;
  translatedTitle: string;
  aiSummary: string;
  sentimentReason: string;
};

/**
 * Plafond de sécurité par requête. La recherche Viraltor affiche jusqu'à
 * 50 solutions : le plafond doit les couvrir toutes (avant : 15, d'où la
 * traduction partielle rapportée par Olivier). Le travail réel est découpé
 * en petits lots ci-dessous pour éviter les réponses IA tronquées.
 */
const MAX_ITEMS_PER_REQUEST = 60;
const BATCH_SIZE = 10;
const PARALLEL_BATCHES = 3;

async function translateBatch(
  items: ItemToTranslate[],
  langName: string
): Promise<TranslatedItem[]> {
  const collected = new Map<string, TranslatedItem>();
  let pending = items;
  // Jusqu'à 3 tentatives, en ne redemandant QUE les éléments manquants
  // (retest live : 2/12 titres restés EN après « fin » de traduction —
  // un lot partiellement réussi n'était jamais complété).
  for (let attempt = 0; attempt < 3 && pending.length > 0; attempt++) {
    const ai = await callViraltorAI({
      system: `Tu es un traducteur professionnel multilingue pour Viraltor. Traduis OBLIGATOIREMENT les champs (translatedTitle, aiSummary, sentimentReason) de CHAQUE élément en ${langName}, de façon naturelle, fluide et fidèle. Même si le texte d'origine est dans une autre langue, la sortie DOIT être 100 % en ${langName}. Conserve exactement le même nombre d'éléments et les mêmes videoId, dans le même ordre.
Réponds STRICTEMENT en JSON valide :
{"items":[{"videoId":"...","translatedTitle":"...","aiSummary":"...","sentimentReason":"..."}]}`,
      prompt: JSON.stringify(pending),
      jsonMode: true,
      temperature: 0.15,
      maxTokens: Math.min(6000, 600 + pending.length * 450),
    });
    if (ai?.text) {
      try {
        const cleaned = ai.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        const parsed = JSON.parse(cleaned) as { items?: TranslatedItem[] };
        const wanted = new Set(pending.map((i) => i.videoId));
        const byId = new Map(pending.map((i) => [i.videoId, i]));
        for (const i of parsed.items ?? []) {
          if (
            i &&
            wanted.has(i.videoId) &&
            typeof i.translatedTitle === "string" &&
            i.translatedTitle.trim() &&
            (typeof i.aiSummary === "string" && i.aiSummary.trim()
              ? true
              : !byId.get(i.videoId)?.aiSummary?.trim())
          ) {
            collected.set(i.videoId, i);
          }
        }
      } catch {
        // JSON tronqué/illisible : tentative suivante sur les manquants.
      }
    }
    pending = pending.filter((i) => !collected.has(i.videoId));
    if (pending.length > 0 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  return Array.from(collected.values());
}

/**
 * POST /api/translate
 * Traduit les titres, résumés IA et avis communauté de TOUTES les solutions
 * affichées (jusqu'à 50) dès que l'utilisateur change de langue, par lots
 * parallèles bornés avec retry. Réussites partielles renvoyées telles
 * quelles + failedIds pour que le client réessaie uniquement les manquants.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    targetLang?: string;
    items?: ItemToTranslate[];
  };

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? targetLang;
  const rawItems = Array.isArray(body.items) ? body.items : [];
  const seen = new Set<string>();
  const items = rawItems
    .filter((i) => i && typeof i.videoId === "string" && !seen.has(i.videoId) && seen.add(i.videoId))
    .slice(0, MAX_ITEMS_PER_REQUEST);

  if (items.length === 0) {
    return NextResponse.json({ items: [], failedIds: [] });
  }

  const batches: ItemToTranslate[][] = [];
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    batches.push(items.slice(i, i + BATCH_SIZE));
  }

  const translated: TranslatedItem[] = [];
  let cursor = 0;
  async function worker() {
    while (cursor < batches.length) {
      const batch = batches[cursor++];
      translated.push(...(await translateBatch(batch, langName)));
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL_BATCHES, batches.length) }, worker)
  );

  const doneIds = new Set(translated.map((i) => i.videoId));
  const failedIds = items.filter((i) => !doneIds.has(i.videoId)).map((i) => i.videoId);

  if (translated.length === 0) {
    return NextResponse.json(
      { error: "translate_failed", items: [], failedIds },
      { status: 502 }
    );
  }

  return NextResponse.json({ items: translated, failedIds });
}
