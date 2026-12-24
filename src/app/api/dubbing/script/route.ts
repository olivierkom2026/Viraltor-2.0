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

export type AgeGroup = "child" | "young_adult" | "adult" | "senior";

export type RawCaptionBlock = {
  startSec: number;
  endSec: number;
  text: string;
};

export type DubSegment = {
  startSec: number;
  endSec: number;
  text: string;
  gender: "male" | "female";
  ageGroup: AgeGroup;
};

export type SpeakerProfile = {
  primaryGender: "male" | "female";
  ageGroup: AgeGroup;
  multiSpeaker: boolean;
  tone: string;
  pace: "calm" | "normal" | "energetic";
};

function parseDurationLabelToSec(label?: string): number {
  if (!label) return 300;
  const parts = label.split(":").map((n) => Number(n));
  if (parts.some((n) => Number.isNaN(n))) return 300;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 300;
}

/**
 * Extrait TOUT le script horodaté complet de la vidéo YouTube (du début 00:00 jusqu'à la fin,
 * même sur une vidéo de 30 min ou 1 heure !) sans aucune troncature.
 */
async function fetchFullYouTubeCaptions(videoId: string): Promise<RawCaptionBlock[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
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
      .filter((l) => l.text.length > 1 && l.text !== "\n" && !/^\[.*\]$/.test(l.text));

    if (rawLines.length === 0) return [];

    // Regroupe TOUTE la vidéo en blocs naturels de ~15 s sans chevauchement (aucune limite arbitraire)
    const grouped: RawCaptionBlock[] = [];
    let current: RawCaptionBlock | null = null;
    for (const line of rawLines) {
      if (!current) {
        current = { ...line };
        continue;
      }
      if (line.startSec - current.startSec < 15 && current.text.length < 240) {
        current.text = `${current.text} ${line.text}`.trim();
        current.endSec = Math.max(current.endSec, line.endSec);
      } else {
        current.endSec = Math.min(current.endSec, line.startSec);
        if (current.endSec <= current.startSec) current.endSec = current.startSec + 4;
        grouped.push(current);
        current = { ...line };
      }
    }
    if (current) grouped.push(current);
    return grouped;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * POST /api/dubbing/script
 * Étape 1 du Studio de Doublage Complet :
 * - Détecte le profil vocal exact via Gemini (sexe, âge enfant/jeune/adulte/senior, ton, rythme)
 * - Extrait TOUS les blocs horodatés de toute la vidéo (00:00 → fin) découpés en lots de 8 blocs (~2 min/lot)
 *   pour que le client traduise & synthétise proprement 100 % de la vidéo avec une vraie barre 1% → 100%.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    videoId?: string;
    title?: string;
    durationLabel?: string;
    targetLang?: string;
  };

  const videoId = String(body.videoId ?? "").trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return NextResponse.json({ error: "invalid_video_id" }, { status: 400 });
  }

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? "Français";
  const youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const totalSec = parseDurationLabelToSec(body.durationLabel);

  const [fullCaptions, profileAi] = await Promise.all([
    fetchFullYouTubeCaptions(videoId),
    callViraltorAI({
      system: `Analyse la voix principale de cette vidéo YouTube et réponds STRICTEMENT en JSON :
{"primaryGender":"male"|"female","ageGroup":"child"|"young_adult"|"adult"|"senior","multiSpeaker":true|false,"tone":"short tone in English","pace":"calm"|"normal"|"energetic"}`,
      prompt: `Identifie le sexe, la tranche d'âge (child <14, young_adult 15-28, adult 29-58, senior 59+), le ton et le rythme du présentateur de "${body.title || ""}".`,
      youtubeUrl,
      jsonMode: true,
      temperature: 0.1,
      maxTokens: 250,
    }),
  ]);

  let profile: SpeakerProfile = {
    primaryGender: "male",
    ageGroup: "adult",
    multiSpeaker: false,
    tone: "warm and natural",
    pace: "normal",
  };

  if (profileAi?.text) {
    try {
      const cleaned = profileAi.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const p = JSON.parse(cleaned) as Partial<SpeakerProfile>;
      const validAge = (v?: string): AgeGroup =>
        v === "child" || v === "young_adult" || v === "adult" || v === "senior" ? v : "adult";
      profile = {
        primaryGender: p.primaryGender === "female" ? "female" : "male",
        ageGroup: validAge(p.ageGroup),
        multiSpeaker: Boolean(p.multiSpeaker),
        tone: p.tone || "warm and natural",
        pace: p.pace === "calm" || p.pace === "energetic" ? p.pace : "normal",
      };
    } catch {
      // garde le profil par défaut
    }
  }

  // Cas 1 (idéal) : on a le script horodaté COMPLET de toute la vidéo → on renvoie tous les lots (~8 blocs / lot)
  if (fullCaptions.length > 0) {
    const batches: RawCaptionBlock[][] = [];
    for (let i = 0; i < fullCaptions.length; i += 8) {
      batches.push(fullCaptions.slice(i, i + 8));
    }
    return NextResponse.json({
      mode: "full_captions_batches",
      totalDurationSec: totalSec,
      totalBlocks: fullCaptions.length,
      speakerProfile: profile,
      batches,
    });
  }

  // Cas 2 (vidéo sans sous-titres YouTube) : Gemini écoute la vidéo et génère des blocs horodatés complets
  const aiFallback = await callViraltorAI({
    system: `Tu es le directeur de doublage studio de Viraltor.
Écoute cette vidéo YouTube (${totalSec}s) et génère une timeline de doublage en ${langName} oral 100 % naturel, découpée en blocs chronologiques contigus SANS chevauchement et SANS AUCUNE répétition entre blocs.
Réponds STRICTEMENT en JSON : {"segments":[{"startSec":0,"endSec":15,"text":"..."}]}`,
    prompt: `Génère le doublage complet en ${langName} de "${body.title || ""}" (${totalSec}s).`,
    youtubeUrl,
    jsonMode: true,
    temperature: 0.25,
    maxTokens: 3800,
  });

  if (aiFallback?.text) {
    try {
      const cleaned = aiFallback.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned) as { segments?: RawCaptionBlock[] };
      const segs: DubSegment[] = (parsed.segments ?? [])
        .filter((s) => typeof s.startSec === "number" && typeof s.text === "string" && s.text.trim())
        .map((s) => ({
          startSec: Math.max(0, Math.round(s.startSec)),
          endSec: Math.max(Math.round(s.startSec) + 6, Math.round(s.endSec || s.startSec + 15)),
          text: s.text.trim(),
          gender: profile.primaryGender,
          ageGroup: profile.ageGroup,
        }));
      if (segs.length > 0) {
        return NextResponse.json({
          mode: "direct_segments",
          totalDurationSec: totalSec,
          totalBlocks: segs.length,
          speakerProfile: profile,
          segments: segs,
        });
      }
    } catch {
      // ignore
    }
  }

  return NextResponse.json({ error: "dubbing_unavailable" }, { status: 502 });
}
