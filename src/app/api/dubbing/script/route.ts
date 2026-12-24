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

export type DubSegment = {
  startSec: number;
  endSec: number;
  text: string;
};

/**
 * Tente d'extraire les sous-titres horodatés natifs de YouTube (timedtext)
 * pour une synchronisation au timing exact de la diction.
 */
async function fetchYouTubeTimedCaptions(videoId: string): Promise<DubSegment[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!watchRes.ok) return [];
    const html = await watchRes.text();
    const match = html.match(/"captionTracks":(\[[\s\S]*?\])/);
    if (!match) return [];
    const tracks = JSON.parse(match[1]) as { baseUrl?: string; languageCode?: string }[];
    const track = tracks.find((t) => t.baseUrl) ?? tracks[0];
    if (!track?.baseUrl) return [];

    const capRes = await fetch(`${track.baseUrl}&fmt=json3`, {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!capRes.ok) return [];
    const capJson = (await capRes.json()) as {
      events?: {
        tStartMs?: number;
        dDurationMs?: number;
        segs?: { utf8?: string }[];
      }[];
    };

    const rawLines = (capJson.events ?? [])
      .map((ev) => {
        const text = (ev.segs ?? [])
          .map((s) => s.utf8 ?? "")
          .join("")
          .replace(/\s+/g, " ")
          .trim();
        const startSec = Math.floor((ev.tStartMs ?? 0) / 1000);
        const durSec = Math.max(1, Math.round((ev.dDurationMs ?? 3000) / 1000));
        return { startSec, endSec: startSec + durSec, text };
      })
      .filter((l) => l.text.length > 1 && l.text !== "\n");

    if (rawLines.length === 0) return [];

    // Regroupe les micro-lignes en blocs fluides de ~14 secondes pour un doublage naturel
    const grouped: DubSegment[] = [];
    let current: DubSegment | null = null;
    for (const line of rawLines) {
      if (!current) {
        current = { ...line };
        continue;
      }
      if (line.startSec - current.startSec < 14 && current.text.length < 220) {
        current.text = `${current.text} ${line.text}`.trim();
        current.endSec = Math.max(current.endSec, line.endSec);
      } else {
        grouped.push(current);
        current = { ...line };
      }
      if (grouped.length >= 24) break;
    }
    if (current && grouped.length < 24) grouped.push(current);
    return grouped;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * POST /api/dubbing/script
 * Génère la timeline de doublage horodatée et traduite dans la langue choisie :
 * - Priorité 1 : Sous-titres horodatés YouTube + traduction rythmée par Gemini
 * - Priorité 2 : Analyse directe de la vidéo YouTube par Gemini (fileData.fileUri)
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    videoId?: string;
    title?: string;
    targetLang?: string;
  };

  const videoId = String(body.videoId ?? "").trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return NextResponse.json({ error: "invalid_video_id" }, { status: 400 });
  }

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? "Français";
  const youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;

  const captions = await fetchYouTubeTimedCaptions(videoId);

  if (captions.length > 0) {
    const ai = await callViraltorAI({
      system: `Tu es un directeur de doublage vocal professionnel pour Viraltor.
Traduis fidèlement chaque segment horodaté en ${langName} naturel et fluide, adapté pour être lu à voix haute dans exactement la même durée (endSec - startSec) que l'original.
Ne change PAS startSec ni endSec.
Réponds STRICTEMENT en JSON valide : {"segments":[{"startSec":0,"endSec":14,"text":"..."}]}`,
      prompt: JSON.stringify(captions),
      jsonMode: true,
      temperature: 0.25,
      maxTokens: 3200,
    });

    if (ai?.text) {
      try {
        const cleaned = ai.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        const parsed = JSON.parse(cleaned) as { segments?: DubSegment[] };
        if (Array.isArray(parsed.segments) && parsed.segments.length > 0) {
          return NextResponse.json({
            source: "captions_synced",
            targetLang,
            segments: parsed.segments.filter(
              (s) =>
                typeof s.startSec === "number" &&
                typeof s.text === "string" &&
                s.text.trim().length > 0
            ),
          });
        }
      } catch {
        // tombe sur le mode natif Gemini vidéo
      }
    }
  }

  // Mode natif Gemini multimodal : Gemini écoute directement la vidéo YouTube et produit la timeline doublée !
  const aiVideo = await callViraltorAI({
    system: `Tu es le moteur de doublage IA synchronisé de Viraltor.
Écoute attentivement cette vidéo YouTube et génère une timeline de doublage vocal fidèle en ${langName} (12 à 18 segments couvrant la vidéo dans l'ordre chronologique avec les timestamps réels startSec/endSec en secondes).
Chaque texte doit être naturel, parlé à la 1re personne comme le créateur, et calibré pour la durée du segment.
Réponds STRICTEMENT en JSON valide : {"segments":[{"startSec":0,"endSec":15,"text":"..."}]}`,
    prompt: `Génère la timeline de doublage vocal en ${langName} pour cette vidéo : "${body.title || ""}".`,
    youtubeUrl,
    jsonMode: true,
    temperature: 0.3,
    maxTokens: 3000,
  });

  if (aiVideo?.text) {
    try {
      const cleaned = aiVideo.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned) as { segments?: DubSegment[] };
      if (Array.isArray(parsed.segments) && parsed.segments.length > 0) {
        return NextResponse.json({
          source: aiVideo.watchedVideo ? "gemini_video_synced" : "gemini_estimated",
          targetLang,
          segments: parsed.segments.filter(
            (s) =>
              typeof s.startSec === "number" &&
              typeof s.text === "string" &&
              s.text.trim().length > 0
          ),
        });
      }
    } catch {
      // fallback ci-dessous
    }
  }

  return NextResponse.json(
    { error: "dubbing_unavailable", segments: [] },
    { status: 502 }
  );
}
