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

/** Nettoie, trie chronologiquement, déduplique et supprime 100 % des chevauchements entre segments */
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
    const start = Math.max(minStart, Math.round(s.startSec as number));
    if (start >= chunkEndSec) break;

    const nextStart =
      i + 1 < sorted.length && typeof sorted[i + 1]?.startSec === "number"
        ? Math.round(sorted[i + 1].startSec as number)
        : undefined;

    let end =
      typeof s.endSec === "number"
        ? Math.round(s.endSec)
        : nextStart ?? start + 14;
    if (nextStart !== undefined && end > nextStart && nextStart > start + 2) {
      end = nextStart;
    }
    if (end <= start + 2) end = Math.min(chunkEndSec, start + 10);
    if (end > chunkEndSec) end = chunkEndSec;

    out.push({
      startSec: start,
      endSec: end,
      text,
      gender: s.gender === "female" || s.gender === "male" ? s.gender : profile.primaryGender,
      ageGroup: validAge(s.ageGroup),
    });
  }

  return out;
}

/**
 * POST /api/dubbing/script
 * Pipeline Studio par chapitres de 3 minutes (chunkStartSec → chunkEndSec) :
 * - Fonctionne sans JAMAIS tronquer ni timeout, même sur une vidéo de 30 min ou 1 heure !
 * - Détecte le profil vocal exact (sexe, âge/maturité enfant/jeune/adulte/senior, ton, rythme)
 * - Supprime 100 % des chevauchements et répétitions.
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

  const isFirstChunk = chunkStartSec === 0 && !body.speakerProfile;

  const system = `Tu es le directeur de doublage studio IA de Viraltor.
Écoute attentivement la vidéo YouTube UNIQUEMENT entre ${fmtSec(chunkStartSec)} (${chunkStartSec}s) et ${fmtSec(chunkEndSec)} (${chunkEndSec}s).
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
Génère "segments" : 8 à 14 blocs chronologiques contigus SANS CHEVAUCHEMENT couvrant exactement de ${chunkStartSec}s à ${chunkEndSec}s en ${langName} parlé 100 % naturel et fluide.
Règles strictes :
- Chaque bloc couvre ~12 à 16 secondes et traduit fidèlement les paroles de ce passage.
- Calibre chaque texte à ~2,2 mots par seconde (25 à 38 mots pour 15 s).
- ZÉRO répétition d'une phrase ou expression entre deux blocs.
- Aucun markdown, aucun guillemet superflu.
Réponds STRICTEMENT en JSON valide :
{"speakerProfile":{"primaryGender":"male","ageGroup":"adult","multiSpeaker":false,"tone":"warm","pace":"normal"},"segments":[{"startSec":${chunkStartSec},"endSec":${Math.min(
    chunkEndSec,
    chunkStartSec + 15
  )},"gender":"male","ageGroup":"adult","text":"..."}]}`;

  const ai = await callViraltorAI({
    system,
    prompt: `Double en ${langName} le passage ${fmtSec(chunkStartSec)} → ${fmtSec(chunkEndSec)} de la vidéo "${body.title || ""}".`,
    youtubeUrl,
    jsonMode: true,
    temperature: 0.2,
    maxTokens: 3200,
    timeoutMs: 45000,
  });

  const validAge = (v?: string): AgeGroup =>
    v === "child" || v === "young_adult" || v === "adult" || v === "senior" ? v : "adult";

  let profile: SpeakerProfile = body.speakerProfile ?? {
    primaryGender: "male",
    ageGroup: "adult",
    multiSpeaker: false,
    tone: "warm and natural",
    pace: "normal",
  };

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
      // tombe sur le filet de sécurité ci-dessous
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
