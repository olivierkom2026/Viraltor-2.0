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
  gender: "male" | "female";
  tone?: string;
};

export type SpeakerProfile = {
  primaryGender: "male" | "female";
  multiSpeaker: boolean;
  tone: string;
  pace: "calm" | "normal" | "energetic";
};

/**
 * POST /api/dubbing/script
 * Analyse la vidéo YouTube avec Gemini (audio + visuel) pour détecter :
 * - le sexe du/des présentateurs (male / female)
 * - le ton et le rythme de diction
 * - la timeline complète des segments traduits et calibrés au rythme exact de la vidéo.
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

  const aiVideo = await callViraltorAI({
    system: `Tu es le directeur de doublage studio IA de Viraltor.
Écoute et regarde attentivement cette vidéo YouTube, puis :
1. Identifie le "speakerProfile" réel de la vidéo :
   - "primaryGender": "male" si c'est une voix d'homme, "female" si c'est une voix de femme.
   - "multiSpeaker": true s'il y a plusieurs intervenants qui parlent, sinon false.
   - "tone": description courte du ton en anglais (ex: "warm, charismatic, conversational", "energetic and inspiring", "calm and educational").
   - "pace": "calm", "normal" ou "energetic".
2. Génère "segments" : une timeline continue de 12 à 20 blocs horodatés contigus (sans trous silencieux entre startSec et endSec) couvrant la vidéo dans l'ordre chronologique en ${langName}.
   - Chaque bloc dure environ 12 à 18 secondes (ex: 0→14, 14→28, 28→44...).
   - Traduis fidèlement ce que dit la personne à ce moment précis, dans un ${langName} parlé 100 % naturel, fluide et agréable (pas de style écrit/robotique, pas de guillemets ni de markdown).
   - Calibre la longueur du texte (environ 25 à 42 mots par bloc de 15 s) pour correspondre exactement au rythme de la vidéo.
   - Indique "gender" ("male" ou "female") sur chaque segment (en alternant si plusieurs intervenants de sexes différents parlent).
Réponds STRICTEMENT en JSON valide :
{
  "speakerProfile": { "primaryGender": "male", "multiSpeaker": false, "tone": "warm and engaging", "pace": "normal" },
  "segments": [
    { "startSec": 0, "endSec": 15, "gender": "male", "tone": "engaging", "text": "..." }
  ]
}`,
    prompt: `Analyse la voix (sexe, ton, rythme) et génère le script de doublage studio continu en ${langName} pour cette vidéo : "${body.title || ""}".`,
    youtubeUrl,
    jsonMode: true,
    temperature: 0.25,
    maxTokens: 3600,
  });

  if (aiVideo?.text) {
    try {
      const cleaned = aiVideo.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned) as {
        speakerProfile?: Partial<SpeakerProfile>;
        segments?: Partial<DubSegment>[];
      };

      const primaryGender: "male" | "female" =
        parsed.speakerProfile?.primaryGender === "female" ? "female" : "male";
      const profile: SpeakerProfile = {
        primaryGender,
        multiSpeaker: Boolean(parsed.speakerProfile?.multiSpeaker),
        tone: parsed.speakerProfile?.tone || "warm, natural and engaging",
        pace:
          parsed.speakerProfile?.pace === "calm" || parsed.speakerProfile?.pace === "energetic"
            ? parsed.speakerProfile.pace
            : "normal",
      };

      const segments: DubSegment[] = (parsed.segments ?? [])
        .filter(
          (s) =>
            typeof s.startSec === "number" &&
            typeof s.text === "string" &&
            s.text.trim().length > 0
        )
        .map((s, idx, arr) => {
          const start = Math.max(0, Math.round(s.startSec as number));
          const nextStart =
            idx + 1 < arr.length && typeof arr[idx + 1]?.startSec === "number"
              ? Math.round(arr[idx + 1].startSec as number)
              : undefined;
          const end = Math.max(
            start + 6,
            typeof s.endSec === "number" ? Math.round(s.endSec) : nextStart ?? start + 15
          );
          return {
            startSec: start,
            endSec: end,
            text: (s.text as string).trim(),
            gender: s.gender === "female" || s.gender === "male" ? s.gender : primaryGender,
            tone: s.tone || profile.tone,
          };
        });

      if (segments.length > 0) {
        return NextResponse.json({
          source: aiVideo.watchedVideo ? "gemini_studio_live" : "gemini_script",
          targetLang,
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
