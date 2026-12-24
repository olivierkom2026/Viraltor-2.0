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

export type DubSegment = {
  startSec: number;
  endSec: number;
  text: string;
  gender: "male" | "female";
  ageGroup: AgeGroup;
  tone?: string;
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
 * Extrait les sous-titres horodatés natifs de YouTube (timedtext json3)
 * pour obtenir les paroles EXACTES et le timing réel seconde par seconde.
 */
async function fetchYouTubeTimedCaptions(
  videoId: string
): Promise<{ startSec: number; endSec: number; text: string }[]> {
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
      .filter((l) => l.text.length > 1 && l.text !== "\n" && !/^\[.*\]$/.test(l.text));

    if (rawLines.length === 0) return [];

    // Regroupe en blocs naturels sans chevauchement de ~12–15 secondes
    const grouped: { startSec: number; endSec: number; text: string }[] = [];
    let current: { startSec: number; endSec: number; text: string } | null = null;
    for (const line of rawLines) {
      if (!current) {
        current = { ...line };
        continue;
      }
      if (line.startSec - current.startSec < 13 && current.text.length < 210) {
        current.text = `${current.text} ${line.text}`.trim();
        current.endSec = Math.max(current.endSec, line.endSec);
      } else {
        current.endSec = Math.min(current.endSec, line.startSec);
        if (current.endSec <= current.startSec) current.endSec = current.startSec + 4;
        grouped.push(current);
        current = { ...line };
      }
      if (grouped.length >= 30) break;
    }
    if (current && grouped.length < 30) grouped.push(current);
    return grouped;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * POST /api/dubbing/script
 * Pipeline Studio en 2 couches :
 * 1. Extrait le vrai script horodaté YouTube (timedtext) si disponible
 * 2. Gemini analyse la vidéo (sexe, âge/maturité enfant/jeune/adulte/senior, ton, rythme, multi-intervenants)
 *    et traduit fidèlement chaque bloc au timing exact SANS répétition.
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

  const realCaptions = await fetchYouTubeTimedCaptions(videoId);

  const systemPrompt =
    realCaptions.length > 0
      ? `Tu es le directeur de doublage studio IA de Viraltor.
Regarde/écoute cette vidéo YouTube pour identifier le vrai "speakerProfile" :
- "primaryGender": "male" ou "female"
- "ageGroup": "child" (enfant < 14 ans), "young_adult" (15-28 ans), "adult" (29-58 ans), ou "senior" (grand-parent / 59+ ans)
- "multiSpeaker": true si plusieurs personnes parlent, sinon false
- "tone": description courte en anglais (ex: "warm, charismatic, conversational")
- "pace": "calm", "normal" ou "energetic"

Ensuite, traduis FIDÈLEMENT chacun des segments horodatés fournis en ${langName} oral 100 % naturel :
- NE RÉPÈTE JAMAIS une phrase ou une expression du segment précédent.
- Garde EXACTEMENT les startSec et endSec d'entrée (sans chevauchement).
- Calibre la longueur de chaque traduction à la durée (endSec - startSec) : environ 2,4 mots par seconde.
- Indique "gender" et "ageGroup" sur chaque segment.
Réponds STRICTEMENT en JSON valide :
{"speakerProfile":{"primaryGender":"male","ageGroup":"adult","multiSpeaker":false,"tone":"...","pace":"normal"},"segments":[{"startSec":0,"endSec":13,"gender":"male","ageGroup":"adult","tone":"...","text":"..."}]}`
      : `Tu es le directeur de doublage studio IA de Viraltor.
Écoute attentivement cette vidéo YouTube (durée totale estimée : ${totalSec} secondes) :
1. Identifie "speakerProfile" :
   - "primaryGender": "male" ou "female"
   - "ageGroup": "child" (enfant < 14 ans), "young_adult" (15-28 ans), "adult" (29-58 ans), ou "senior" (grand-parent / 59+ ans)
   - "multiSpeaker": true/false
   - "tone": ton en anglais
   - "pace": "calm" | "normal" | "energetic"
2. Transcris et traduis le contenu réel de la vidéo en ${langName} oral 100 % naturel, découpé en blocs chronologiques contigus SANS CHEVAUCHEMENT (ex. 0→14, 14→28, 28→42...) jusqu'à couvrir la vidéo (max 24 blocs).
   - INTERDICTION ABSOLUE de répéter des phrases ou expressions entre deux blocs consécutifs : chaque bloc doit avancer dans la vidéo.
   - Calibre chaque bloc à environ 2,4 mots par seconde pour suivre exactement le rythme.
Réponds STRICTEMENT en JSON valide :
{"speakerProfile":{"primaryGender":"male","ageGroup":"adult","multiSpeaker":false,"tone":"...","pace":"normal"},"segments":[{"startSec":0,"endSec":14,"gender":"male","ageGroup":"adult","tone":"...","text":"..."}]}`;

  const userPrompt =
    realCaptions.length > 0
      ? `Vidéo : "${body.title || ""}". Traduis ces ${realCaptions.length} segments horodatés en ${langName} sans aucune répétition :\n${JSON.stringify(
          realCaptions
        )}`
      : `Analyse la voix (sexe, âge/maturité, ton, rythme) et génère le doublage continu en ${langName} pour la vidéo "${body.title || ""}" (${totalSec}s).`;

  const aiVideo = await callViraltorAI({
    system: systemPrompt,
    prompt: userPrompt,
    youtubeUrl,
    jsonMode: true,
    temperature: 0.2,
    maxTokens: 4000,
  });

  if (aiVideo?.text) {
    try {
      const cleaned = aiVideo.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned) as {
        speakerProfile?: Partial<SpeakerProfile>;
        segments?: Partial<DubSegment>[];
      };

      const validAge = (v?: string): AgeGroup =>
        v === "child" || v === "young_adult" || v === "adult" || v === "senior"
          ? v
          : "adult";

      const primaryGender: "male" | "female" =
        parsed.speakerProfile?.primaryGender === "female" ? "female" : "male";
      const primaryAge = validAge(parsed.speakerProfile?.ageGroup);

      const profile: SpeakerProfile = {
        primaryGender,
        ageGroup: primaryAge,
        multiSpeaker: Boolean(parsed.speakerProfile?.multiSpeaker),
        tone: parsed.speakerProfile?.tone || "warm, natural and engaging",
        pace:
          parsed.speakerProfile?.pace === "calm" || parsed.speakerProfile?.pace === "energetic"
            ? parsed.speakerProfile.pace
            : "normal",
      };

      // Nettoyage strict : tri chronologique, aucun chevauchement, déduplication anti-répétition
      const rawSegs = (parsed.segments ?? [])
        .filter(
          (s) =>
            typeof s.startSec === "number" &&
            typeof s.text === "string" &&
            s.text.trim().length > 2
        )
        .sort((a, b) => (a.startSec as number) - (b.startSec as number));

      const segments: DubSegment[] = [];
      let prevTextNorm = "";

      for (let idx = 0; idx < rawSegs.length; idx++) {
        const s = rawSegs[idx];
        const text = (s.text as string).replace(/\s+/g, " ").trim();
        const textNorm = text.toLowerCase();
        // Filtre anti-répétition : ignore tout segment identique au précédent
        if (textNorm === prevTextNorm) continue;
        prevTextNorm = textNorm;

        const prevEnd = segments.length > 0 ? segments[segments.length - 1].endSec : 0;
        const start = Math.max(prevEnd, Math.round(s.startSec as number));
        const nextStart =
          idx + 1 < rawSegs.length && typeof rawSegs[idx + 1]?.startSec === "number"
            ? Math.round(rawSegs[idx + 1].startSec as number)
            : undefined;
        let end =
          typeof s.endSec === "number" ? Math.round(s.endSec) : nextStart ?? start + 14;
        if (nextStart !== undefined && end > nextStart && nextStart > start + 2) {
          end = nextStart;
        }
        if (end <= start + 2) end = start + 8;

        segments.push({
          startSec: start,
          endSec: end,
          text,
          gender: s.gender === "female" || s.gender === "male" ? s.gender : primaryGender,
          ageGroup: validAge(s.ageGroup) || primaryAge,
          tone: s.tone || profile.tone,
        });
      }

      if (segments.length > 0) {
        return NextResponse.json({
          source: realCaptions.length > 0 ? "timed_captions_studio" : "gemini_studio_live",
          targetLang,
          totalDurationSec: totalSec,
          speakerProfile: profile,
          segments,
        });
      }
    } catch {
      // erreur de parsing
    }
  }

  return NextResponse.json(
    { error: "dubbing_unavailable", segments: [] },
    { status: 502 }
  );
}
