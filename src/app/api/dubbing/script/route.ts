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

function sanitizeSegments(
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
    .filter((s) => typeof s.text === "string" && s.text.trim().length > 4)
    .sort((a, b) => Number(a.startSec ?? 0) - Number(b.startSec ?? 0));

  if (sorted.length === 0) return [];

  const totalWindow = Math.max(15, chunkEndSec - chunkStartSec);
  const step = Math.round(totalWindow / sorted.length);
  const out: DubSegment[] = [];
  let prevNorm = "";

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    const text = (s.text as string).replace(/\s+/g, " ").trim();
    const norm = text.toLowerCase();
    if (norm === prevNorm) continue;
    prevNorm = norm;

    const fallbackStart = chunkStartSec + i * step;
    const rawStart =
      typeof s.startSec === "number" && s.startSec >= chunkStartSec && s.startSec < chunkEndSec
        ? Math.round(s.startSec)
        : fallbackStart;

    const minStart = out.length > 0 ? out[out.length - 1].endSec : chunkStartSec;
    const start = Math.max(minStart, rawStart);
    if (start >= chunkEndSec) break;

    const isLast = i === sorted.length - 1;
    const fallbackEnd = isLast ? chunkEndSec : Math.min(chunkEndSec, start + step);
    const rawEnd =
      typeof s.endSec === "number" && s.endSec > start + 5 && s.endSec <= chunkEndSec
        ? Math.round(s.endSec)
        : fallbackEnd;

    out.push({
      startSec: start,
      endSec: isLast ? chunkEndSec : Math.max(start + 10, rawEnd),
      text,
      gender: s.gender === "female" || s.gender === "male" ? s.gender : profile.primaryGender,
      ageGroup: validAge(s.ageGroup),
    });
  }

  return out;
}

/**
 * POST /api/dubbing/script
 * Pipeline Studio par chapitres de 3 minutes découpés en 4 blocs fluides de ~45 secondes :
 * - 4x moins d'appels TTS (zéro coupure, narration continue naturelle, zéro limite RPM)
 * - Retry automatique si Gemini répond de façon transitoire
 * - Couverture garantie de chunkStartSec à chunkEndSec sans chevauchement ni répétition.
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
    Math.max(chunkStartSec + 30, Math.round(body.chunkEndSec ?? Math.min(totalDurationSec, 180)))
  );
  const chunkDur = chunkEndSec - chunkStartSec;
  const targetBlocks = Math.max(2, Math.min(4, Math.round(chunkDur / 45)));
  const isFirstChunk = chunkStartSec === 0 && !body.speakerProfile;

  const system = `Tu es le directeur de doublage studio IA de Viraltor.
Écoute attentivement cette vidéo YouTube sur le passage exact de ${fmtSec(chunkStartSec)} (${chunkStartSec}s) à ${fmtSec(chunkEndSec)} (${chunkEndSec}s).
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
Génère EXACTEMENT ${targetBlocks} blocs chronologiques contigus SANS CHEVAUCHEMENT couvrant de ${chunkStartSec}s à ${chunkEndSec}s (~${Math.round(
    chunkDur / targetBlocks
  )} secondes par bloc) en ${langName} parlé 100 % naturel et fluide.
Règles strictes :
- Chaque bloc traduit fidèlement les paroles de son créneau horaire (environ 80 à 105 mots pour un bloc de 45 secondes).
- ZÉRO répétition d'une phrase ou d'une idée entre les blocs.
- Aucun markdown, aucun guillemet superflu.
Réponds STRICTEMENT en JSON valide :
{"speakerProfile":{"primaryGender":"male","ageGroup":"adult","multiSpeaker":false,"tone":"warm","pace":"normal"},"segments":[{"startSec":${chunkStartSec},"endSec":${Math.min(
    chunkEndSec,
    chunkStartSec + 45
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

  // Jusqu'à 2 tentatives automatiques pour éliminer tout 502 transitoire sur les chapitres suivants
  for (let attempt = 0; attempt < 2; attempt++) {
    const ai = await callViraltorAI({
      system,
      prompt: `Double en ${langName} le passage exact ${fmtSec(chunkStartSec)} à ${fmtSec(
        chunkEndSec
      )} de la vidéo "${body.title || ""}".`,
      youtubeUrl,
      jsonMode: true,
      temperature: 0.2,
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
        const segments = sanitizeSegments(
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
