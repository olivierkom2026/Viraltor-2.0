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
};

export type SpeakerProfile = {
  primaryGender: "male" | "female";
  ageGroup: AgeGroup;
  multiSpeaker: boolean;
  tone: string;
  pace: "calm" | "normal" | "energetic";
};

function parseDurationLabelToSec(label?: string): number {
  if (!label) return 240;
  const parts = label.split(":").map((n) => Number(n));
  if (parts.some((n) => Number.isNaN(n))) return 240;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 240;
}

function fmtSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Nettoie et trie les répliques en PRÉSERVANT les vrais silences/pauses entre les prises de parole
 * (ne comble JAMAIS un silence si le présentateur ne parle pas !).
 */
function sanitizeSpeechAlignedSegments(
  raw: Partial<DubSegment>[],
  chunkStartSec: number,
  chunkEndSec: number,
  profile: SpeakerProfile
): DubSegment[] {
  const validAge = (v?: string): AgeGroup =>
    v === "child" || v === "young_adult" || v === "adult" || v === "senior"
      ? v
      : profile.ageGroup;

  const sorted = raw
    .filter(
      (s) =>
        typeof s.startSec === "number" &&
        typeof s.text === "string" &&
        s.text.trim().length > 2
    )
    .sort((a, b) => (a.startSec as number) - (b.startSec as number));

  const out: DubSegment[] = [];
  let prevNorm = "";

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    const text = (s.text as string).replace(/\s+/g, " ").trim();
    const norm = text.toLowerCase();
    if (norm === prevNorm) continue;
    prevNorm = norm;

    const minStart = out.length > 0 ? out[out.length - 1].endSec : chunkStartSec;
    const rawStart = Math.round((s.startSec as number) * 10) / 10;
    const start = Math.max(minStart, rawStart);
    if (start >= chunkEndSec - 0.5) break;

    const nextStart =
      i + 1 < sorted.length && typeof sorted[i + 1]?.startSec === "number"
        ? Math.round((sorted[i + 1].startSec as number) * 10) / 10
        : undefined;

    let end =
      typeof s.endSec === "number" && s.endSec > start + 1
        ? Math.round(s.endSec * 10) / 10
        : Math.min(chunkEndSec, start + 9);

    if (nextStart !== undefined && end > nextStart && nextStart > start + 1.2) {
      end = nextStart;
    }
    if (end > chunkEndSec) end = chunkEndSec;
    if (end <= start + 1) continue;

    out.push({
      startSec: start,
      endSec: end,
      text,
      gender: s.gender === "female" || s.gender === "male" ? s.gender : profile.primaryGender,
      ageGroup: validAge(s.ageGroup),
    });
  }

  // Fusionne les répliques trop courtes adjacentes (même voix, pause < 0,6 s,
  // total <= 16 s) : des phrases plus longues sonnent plus humaines au TTS.
  const merged: DubSegment[] = [];
  for (const seg of out) {
    const prev = merged[merged.length - 1];
    const gap = prev ? seg.startSec - prev.endSec : Number.POSITIVE_INFINITY;
    const combined = prev ? seg.endSec - prev.startSec : 0;
    if (
      prev &&
      prev.gender === seg.gender &&
      prev.ageGroup === seg.ageGroup &&
      gap >= 0 &&
      gap < 0.6 &&
      combined <= 16 &&
      seg.endSec - seg.startSec < 6
    ) {
      prev.endSec = seg.endSec;
      prev.text = `${prev.text.replace(/[\s.]+$/, "")}, ${seg.text.charAt(0).toLowerCase()}${seg.text.slice(1)}`;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * POST /api/dubbing/script
 * Analyse ultra-précise des prises de parole ET des silences par tranche de 2 minutes :
 * - Respecte exactement quand la personne commence à parler (startSec) et s'arrête (endSec)
 * - Laisse des trous silencieux réels lors des pauses, intros musicales ou transitions
 * - Calibre le nombre de mots exactement à la durée de chaque prise de parole (2,4 mots/sec).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    videoId?: string;
    title?: string;
    durationLabel?: string;
    targetLang?: string;
    chunkStartSec?: number;
    chunkEndSec?: number;
    speakerProfile?: SpeakerProfile;
  };

  const videoId = String(body.videoId ?? "").trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return NextResponse.json({ error: "invalid_video_id" }, { status: 400 });
  }

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? "Français";
  const youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const totalDurationSec = parseDurationLabelToSec(body.durationLabel);

  const chunkStartSec = Math.max(0, Math.round(body.chunkStartSec ?? 0));
  const chunkEndSec = Math.min(
    totalDurationSec,
    Math.max(chunkStartSec + 20, Math.round(body.chunkEndSec ?? Math.min(totalDurationSec, 120)))
  );
  const isFirstChunk = chunkStartSec === 0 && !body.speakerProfile;

  const system = `Tu es un ingénieur de synchronisation et doublage cinéma pour Viraltor.
Écoute AVEC PRÉCISION l'audio de cette vidéo YouTube uniquement entre ${fmtSec(chunkStartSec)} (${chunkStartSec}s) et ${fmtSec(chunkEndSec)} (${chunkEndSec}s).
${
  isFirstChunk
    ? `1. Identifie "speakerProfile" :
   - "primaryGender": "male" ou "female"
   - "ageGroup": "child" (<14 ans), "young_adult" (15-28 ans), "adult" (29-58 ans), ou "senior" (59+ ans)
   - "multiSpeaker": true/false
   - "tone": ton court en anglais
   - "pace": "calm" | "normal" | "energetic"`
    : ""
}
2. Génère "segments" : les VRAIES prises de parole de la personne entre ${chunkStartSec}s et ${chunkEndSec}s (répliques de 8 à 16 secondes de préférence, phrases complètes) traduites en ${langName} parlé 100 % naturel, comme un vrai doublage professionnel : contractions naturelles, ponctuation expressive (virgules pour respirer, points pour marquer les idées), aucun style télégraphique. Garde l'orthographe d'origine des marques et noms propres. Écris les nombres et prix comme ils se prononcent.
RÈGLES CRITIQUES DE RYTHME ET DE SILENCE :
- "startSec" = la seconde EXACTE où la personne commence sa phrase dans la vidéo originale (au dixième près, ex. 3.5).
- "endSec" = la seconde EXACTE où la personne s'arrête de parler ou fait une pause (ex. 11.2).
- S'il y a une intro musicale, une transition ou un silence dans la vidéo originale, NE METS AUCUN SEGMENT pendant ce silence : laisse un trou réel entre endSec du segment N et startSec du segment N+1 !
- Calibre STRICTEMENT la longueur de chaque texte à la durée (endSec - startSec) : environ 2,3 mots par seconde (ex. 8 secondes = ~18 mots max) pour que la voix doublée démarre ET s'arrête pile en même temps que l'orateur.
- ZÉRO répétition d'une phrase entre deux segments.
Réponds STRICTEMENT en JSON valide :
{"speakerProfile":{"primaryGender":"male","ageGroup":"adult","multiSpeaker":false,"tone":"warm","pace":"normal"},"segments":[{"startSec":${chunkStartSec},"endSec":${Math.min(
    chunkEndSec,
    chunkStartSec + 9
  )},"gender":"male","ageGroup":"adult","text":"..."}]}`;

  const validAge = (v?: string): AgeGroup =>
    v === "child" || v === "young_adult" || v === "adult" || v === "senior" ? v : "adult";

  let profile: SpeakerProfile = body.speakerProfile ?? {
    primaryGender: "male",
    ageGroup: "adult",
    multiSpeaker: false,
    tone: "warm and natural",
    pace: "normal",
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const ai = await callViraltorAI({
      system,
      prompt: `Synchronise et traduis en ${langName} les vraies prises de parole (avec leurs pauses/silences exacts) entre ${fmtSec(
        chunkStartSec
      )} et ${fmtSec(chunkEndSec)} de "${body.title || ""}".`,
      youtubeUrl,
      jsonMode: true,
      temperature: 0.15,
      maxTokens: 3200,
      timeoutMs: 45000,
    });

    if (ai?.text) {
      try {
        const cleaned = ai.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        const parsed = JSON.parse(cleaned) as {
          speakerProfile?: Partial<SpeakerProfile>;
          segments?: Partial<DubSegment>[];
        };
        if (isFirstChunk && parsed.speakerProfile) {
          profile = {
            primaryGender: parsed.speakerProfile.primaryGender === "female" ? "female" : "male",
            ageGroup: validAge(parsed.speakerProfile.ageGroup),
            multiSpeaker: Boolean(parsed.speakerProfile.multiSpeaker),
            tone: parsed.speakerProfile.tone || "warm and natural",
            pace:
              parsed.speakerProfile.pace === "calm" || parsed.speakerProfile.pace === "energetic"
                ? parsed.speakerProfile.pace
                : "normal",
          };
        }
        const segments = sanitizeSpeechAlignedSegments(
          parsed.segments ?? [],
          chunkStartSec,
          chunkEndSec,
          profile
        );
        if (segments.length > 0) {
          return NextResponse.json({
            totalDurationSec,
            chunkStartSec,
            chunkEndSec,
            speakerProfile: profile,
            segments,
          });
        }
      } catch {
        // retry
      }
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  return NextResponse.json(
    {
      error: "dubbing_chunk_failed",
      totalDurationSec,
      chunkStartSec,
      chunkEndSec,
      speakerProfile: profile,
      segments: [],
    },
    { status: 502 }
  );
}
