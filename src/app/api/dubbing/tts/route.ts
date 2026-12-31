import { NextRequest, NextResponse } from "next/server";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { dedupeRepeatedPhrases } from "@/lib/viraltor/voice-text";
import { normalizePcm16 } from "@/lib/viraltor/audio-normalize";
import {
  readProviderError,
  type ProviderFailure,
} from "@/lib/viraltor/provider-error";

export const maxDuration = 60;

const GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";

const LANG_NAMES: Record<string, string> = {
  fr: "French", en: "English", es: "Spanish", pt: "Portuguese", de: "German",
  it: "Italian", ar: "Arabic", hi: "Hindi", zh: "Chinese", ja: "Japanese",
  ko: "Korean", tr: "Turkish",
};

/**
 * Lexique de prononciation : respelling phonétique des marques/noms propres
 * fréquents, appliqué UNIQUEMENT au texte envoyé au synthétiseur
 * (la légende affichée garde l'orthographe d'origine).
 */
const PRONUNCIATION_LEXICON: Record<string, Array<[RegExp, string]>> = {
  fr: [
    [/\bShopify\b/g, "Chopifaï"],
    [/\bYouTube\b/g, "Youtoube"],
    [/\bWhatsApp\b/g, "Ouatsap"],
    [/\bInstagram\b/g, "Innstagramme"],
    [/\bTikTok\b/g, "Tiktoke"],
    [/\bChatGPT\b/g, "Tchate Jipiti"],
    [/\bOpenAI\b/g, "Opeune Aille"],
    [/\bPeak Design\b/g, "Pike Dizaïne"],
    [/\bBuck Mason\b/g, "Beuk Méssone"],
    [/\bTracksmith\b/g, "Traksmithe"],
    [/\bWho Gives a Crap\b/g, "Hou Guivz e Crape"],
    [/\be-?commerce\b/gi, "i-commerce"],
    [/\bSaaS\b/g, "Sasse"],
  ],
  es: [
    [/\bShopify\b/g, "Shopifai"],
    [/\bYouTube\b/g, "Yutub"],
    [/\bWhatsApp\b/g, "Uatsap"],
  ],
  pt: [
    [/\bShopify\b/g, "Shopifai"],
    [/\bYouTube\b/g, "Iutubi"],
    [/\bWhatsApp\b/g, "Uatsapi"],
  ],
};

function applyPronunciationLexicon(text: string, lang: string): string {
  let out = text;
  for (const [pattern, replacement] of PRONUNCIATION_LEXICON[lang] ?? []) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/** Ponctuation naturelle pour la synthèse : respirations, fin de phrase claire. */
function normalizeForSpeech(text: string): string {
  let out = dedupeRepeatedPhrases(text)
    .replace(/\s+/g, " ")
    .replace(/\.{3,}|…/g, ".")
    .replace(/\s[-–—]\s/g, ", ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .trim();
  if (out && !/[.!?…]$/.test(out)) out += ".";
  return out;
}

type VoiceDirection = {
  tone?: string;
  pace?: "calm" | "normal" | "energetic";
  durationSec?: number;
  lang: string;
  gender?: string;
  ageGroup?: string;
  /** Rang de l'intervenant parmi ceux du même sexe/âge (0, 1, 2…) :
   *  deux personnes semblables reçoivent des voix différentes et stables. */
  voiceVariant?: number;
};

/**
 * Direction vocale transmise à Gemini TTS : c'est elle qui fait la différence
 * entre une lecture « IA » plate et un doublage humain et professionnel.
 */
function buildGeminiPrompt(text: string, dir: VoiceDirection): string {
  const langName = LANG_NAMES[dir.lang] ?? "French";
  const paceText =
    dir.pace === "calm"
      ? "a calm, measured pace"
      : dir.pace === "energetic"
        ? "an energetic, upbeat pace"
        : "a natural conversational pace";
  const toneText = dir.tone?.trim() ? dir.tone.trim() : "warm and natural";
  const durationText =
    dir.durationSec && dir.durationSec > 0
      ? ` Aim to finish in about ${Math.round(dir.durationSec)} seconds without rushing.`
      : "";
  const persona =
    dir.ageGroup === "child"
      ? "a child"
      : dir.ageGroup === "senior"
        ? "an older senior"
        : dir.ageGroup === "young_adult"
          ? "a young adult"
          : "an adult";
  const genderText = dir.gender === "female" ? "woman" : dir.gender === "male" ? "man" : "person";
  const maturityText =
    dir.ageGroup === "child"
      ? "a light, bright, youthful voice — natural and clear, never a caricature"
      : dir.ageGroup === "senior"
        ? "a warm, slightly grainy, mature voice with unhurried phrasing"
        : dir.ageGroup === "young_adult"
          ? "a fresh, clear, youthful voice with lively energy"
          : "a grounded, resonant, mature voice";
  return (
    `You are a professional voice actor dubbing a video into ${langName}. ` +
    `You voice ONE specific character throughout: ${persona} ${genderText} with ${maturityText}, ` +
    `a consistent, recognizable voice — never drift toward another character's voice. ` +
    `Speak like a real human: ${toneText} tone, ${paceText}, natural intonation that rises and falls ` +
    `slightly differently from sentence to sentence, small breaths at commas, a brief pause before ` +
    `the key point, emphasis on the key words, and a slight smile in the voice. ` +
    `Never sound robotic or monotone, and never repeat a word or phrase that is not in the transcript.${durationText} ` +
    `Read only the following transcript, exactly as written:\n\n${text}`
  );
}

type NeuralVoiceSet = {
  maleAdult: string;
  maleYoung: string;
  maleChild: string;
  femaleAdult: string;
  femaleYoung: string;
  femaleChild: string;
};

/** Voix neurales HD (Microsoft Neural) par langue, sexe et maturité pour les 12 langues Viraltor */
const NEURAL_VOICES: Record<string, NeuralVoiceSet> = {
  fr: {
    maleAdult: "fr-FR-HenriNeural",
    maleYoung: "fr-FR-RemyMultilingualNeural",
    maleChild: "fr-FR-RemyMultilingualNeural",
    femaleAdult: "fr-FR-DeniseNeural",
    femaleYoung: "fr-FR-VivienneMultilingualNeural",
    femaleChild: "fr-FR-EloiseNeural",
  },
  en: {
    maleAdult: "en-US-AndrewMultilingualNeural",
    maleYoung: "en-US-BrianMultilingualNeural",
    maleChild: "en-US-AnaNeural",
    femaleAdult: "en-US-AvaMultilingualNeural",
    femaleYoung: "en-US-EmmaMultilingualNeural",
    femaleChild: "en-US-AnaNeural",
  },
  es: {
    maleAdult: "es-ES-AlvaroNeural",
    maleYoung: "es-MX-JorgeNeural",
    maleChild: "es-MX-JorgeNeural",
    femaleAdult: "es-ES-ElviraNeural",
    femaleYoung: "es-MX-DaliaNeural",
    femaleChild: "es-MX-DaliaNeural",
  },
  pt: {
    maleAdult: "pt-BR-AntonioNeural",
    maleYoung: "pt-BR-FabioNeural",
    maleChild: "pt-BR-FabioNeural",
    femaleAdult: "pt-BR-FranciscaNeural",
    femaleYoung: "pt-BR-ThalitaMultilingualNeural",
    femaleChild: "pt-BR-LeticiaNeural",
  },
  de: {
    maleAdult: "de-DE-ConradNeural",
    maleYoung: "de-DE-FlorianMultilingualNeural",
    maleChild: "de-DE-FlorianMultilingualNeural",
    femaleAdult: "de-DE-KatjaNeural",
    femaleYoung: "de-DE-SeraphinaMultilingualNeural",
    femaleChild: "de-DE-GiselaNeural",
  },
  it: {
    maleAdult: "it-IT-DiegoNeural",
    maleYoung: "it-IT-GiuseppeMultilingualNeural",
    maleChild: "it-IT-GiuseppeMultilingualNeural",
    femaleAdult: "it-IT-ElsaNeural",
    femaleYoung: "it-IT-IsabellaNeural",
    femaleChild: "it-IT-IsabellaNeural",
  },
  ar: {
    maleAdult: "ar-SA-HamedNeural",
    maleYoung: "ar-EG-ShakirNeural",
    maleChild: "ar-SA-HamedNeural",
    femaleAdult: "ar-SA-ZariyahNeural",
    femaleYoung: "ar-EG-SalmaNeural",
    femaleChild: "ar-SA-ZariyahNeural",
  },
  hi: {
    maleAdult: "hi-IN-MadhurNeural",
    maleYoung: "hi-IN-MadhurNeural",
    maleChild: "hi-IN-MadhurNeural",
    femaleAdult: "hi-IN-SwaraNeural",
    femaleYoung: "hi-IN-SwaraNeural",
    femaleChild: "hi-IN-SwaraNeural",
  },
  zh: {
    maleAdult: "zh-CN-YunxiNeural",
    maleYoung: "zh-CN-YunjianNeural",
    maleChild: "zh-CN-YunxiaNeural",
    femaleAdult: "zh-CN-XiaoxiaoNeural",
    femaleYoung: "zh-CN-XiaoyiNeural",
    femaleChild: "zh-CN-XiaoshuangNeural",
  },
  ja: {
    maleAdult: "ja-JP-KeitaNeural",
    maleYoung: "ja-JP-KeitaNeural",
    maleChild: "ja-JP-KeitaNeural",
    femaleAdult: "ja-JP-NanamiNeural",
    femaleYoung: "ja-JP-NanamiNeural",
    femaleChild: "ja-JP-NanamiNeural",
  },
  ko: {
    maleAdult: "ko-KR-InJoonNeural",
    maleYoung: "ko-KR-HyunsuMultilingualNeural",
    maleChild: "ko-KR-InJoonNeural",
    femaleAdult: "ko-KR-SunHiNeural",
    femaleYoung: "ko-KR-SunHiNeural",
    femaleChild: "ko-KR-SunHiNeural",
  },
  tr: {
    maleAdult: "tr-TR-AhmetNeural",
    maleYoung: "tr-TR-AhmetNeural",
    maleChild: "tr-TR-AhmetNeural",
    femaleAdult: "tr-TR-EmelNeural",
    femaleYoung: "tr-TR-EmelNeural",
    femaleChild: "tr-TR-EmelNeural",
  },
};

/**
 * Voix Edge supplémentaires par langue/sexe pour différencier plusieurs
 * intervenants du même sexe/âge (variante 1, 2…). Quand le catalogue d'une
 * langue est épuisé, la hauteur (pitch) différencie encore les voix.
 */
const NEURAL_VOICE_POOLS: Record<string, { male: string[]; female: string[] }> = {
  fr: {
    male: ["fr-FR-HenriNeural", "fr-FR-RemyMultilingualNeural", "fr-FR-JeromeNeural", "fr-FR-MauriceNeural", "fr-FR-YvesNeural"],
    female: ["fr-FR-DeniseNeural", "fr-FR-VivienneMultilingualNeural", "fr-FR-EloiseNeural", "fr-FR-JacquelineNeural", "fr-FR-JosephineNeural"],
  },
  en: {
    male: ["en-US-AndrewMultilingualNeural", "en-US-BrianMultilingualNeural", "en-US-ChristopherNeural", "en-US-EricNeural", "en-US-GuyNeural"],
    female: ["en-US-AvaMultilingualNeural", "en-US-EmmaMultilingualNeural", "en-US-JennyNeural", "en-US-AriaNeural", "en-US-MichelleNeural"],
  },
  es: {
    male: ["es-ES-AlvaroNeural", "es-MX-JorgeNeural", "es-ES-ArnauNeural", "es-MX-CecilioNeural"],
    female: ["es-ES-ElviraNeural", "es-MX-DaliaNeural", "es-ES-AbrilNeural", "es-MX-CandelaNeural"],
  },
  pt: {
    male: ["pt-BR-AntonioNeural", "pt-BR-FabioNeural", "pt-BR-DonatoNeural", "pt-BR-HumbertoNeural"],
    female: ["pt-BR-FranciscaNeural", "pt-BR-ThalitaMultilingualNeural", "pt-BR-BrendaNeural", "pt-BR-ElzaNeural"],
  },
  de: {
    male: ["de-DE-ConradNeural", "de-DE-FlorianMultilingualNeural", "de-DE-BerndNeural", "de-DE-ChristophNeural"],
    female: ["de-DE-KatjaNeural", "de-DE-SeraphinaMultilingualNeural", "de-DE-AmalaNeural", "de-DE-ElkeNeural"],
  },
  it: {
    male: ["it-IT-DiegoNeural", "it-IT-GiuseppeMultilingualNeural", "it-IT-BenignoNeural", "it-IT-CalimeroNeural"],
    female: ["it-IT-ElsaNeural", "it-IT-IsabellaNeural", "it-IT-FabiolaNeural", "it-IT-ImeldaNeural"],
  },
  zh: {
    male: ["zh-CN-YunxiNeural", "zh-CN-YunjianNeural", "zh-CN-YunyangNeural", "zh-CN-YunyeNeural"],
    female: ["zh-CN-XiaoxiaoNeural", "zh-CN-XiaoyiNeural", "zh-CN-XiaohanNeural", "zh-CN-XiaomengNeural"],
  },
};

function pickNeuralVoice(
  lang: string,
  gender?: string,
  ageGroup?: string,
  voiceVariant = 0
): string {
  const set = NEURAL_VOICES[lang] ?? NEURAL_VOICES.fr;
  const base =
    gender === "female"
      ? ageGroup === "child"
        ? set.femaleChild
        : ageGroup === "young_adult"
          ? set.femaleYoung
          : set.femaleAdult
      : ageGroup === "child"
        ? set.maleChild
        : ageGroup === "young_adult"
          ? set.maleYoung
          : set.maleAdult;
  if (voiceVariant <= 0) return base;
  const pool = NEURAL_VOICE_POOLS[lang]?.[gender === "female" ? "female" : "male"];
  if (!pool || pool.length === 0) return base;
  // Variante stable : on tourne dans le catalogue sans retomber sur la voix de base
  const candidates = pool.filter((v) => v !== base);
  if (candidates.length === 0) return base;
  return candidates[(voiceVariant - 1) % candidates.length];
}

/**
 * Catalogues de voix prébuilt Gemini par sexe et maturité. La variante
 * (rang de l'intervenant parmi ses semblables) fait tourner le catalogue :
 * deux hommes adultes, ou deux femmes, n'ont plus la même voix, et chacun
 * garde la sienne du début à la fin de la vidéo.
 */
const GEMINI_VOICE_POOLS: Record<string, string[]> = {
  female_child: ["Leda", "Zephyr", "Aoede"],
  female_young_adult: ["Zephyr", "Aoede", "Callirhoe", "Autonoe", "Despina"],
  female_adult: ["Aoede", "Kore", "Callirhoe", "Erinome", "Laomedeia", "Sulafat"],
  female_senior: ["Kore", "Aoede", "Vindemiatrix", "Sulafat"],
  male_child: ["Puck", "Zephyr", "Leda"],
  male_young_adult: ["Puck", "Fenrir", "Umbriel", "Achird", "Sadachbia"],
  male_adult: ["Charon", "Orus", "Fenrir", "Iapetus", "Algieba", "Schedar"],
  male_senior: ["Orus", "Charon", "Gacrux", "Algenib"],
};

function pickGeminiVoice(
  gender?: string,
  ageGroup?: string,
  pace?: string,
  voiceVariant = 0
): string {
  const g = gender === "female" ? "female" : "male";
  const age =
    ageGroup === "child" || ageGroup === "young_adult" || ageGroup === "senior"
      ? ageGroup
      : "adult";
  const pool = GEMINI_VOICE_POOLS[`${g}_${age}`];
  // Rythme énergique : on démarre un cran plus loin dans le catalogue
  const offset = pace === "energetic" && voiceVariant === 0 && age === "adult" ? 2 : 0;
  return pool[(voiceVariant + offset) % pool.length];
}

function wrapPcmAsWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function synthesizeWithGemini(
  text: string,
  voiceName: string,
  direction: VoiceDirection
): Promise<{ buffer: Buffer; contentType: string } | { failure: ProviderFailure }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { failure: "unavailable" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: buildGeminiPrompt(text, direction) }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        }),
        signal: controller.signal,
        cache: "no-store",
      }
    );
    if (!res.ok) {
      // Corps d'erreur lu et classé : 403 permission / 429 par minute
      // ne sont pas des crédits journaliers épuisés (31/12/2026).
      // Le relais Edge ci-dessous reste tenté dans tous les cas.
      const info = await readProviderError(res, "gemini-tts", GEMINI_TTS_MODEL);
      return { failure: info.failure };
    }
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
      }>;
    };
    const inline = json.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) return { failure: "unavailable" };

    const rawBuffer = Buffer.from(inline.data, "base64");
    const mime = inline.mimeType || "audio/L16;codec=pcm;rate=24000";
    if (/pcm|L16/i.test(mime)) {
      const rateMatch = mime.match(/rate=(\d+)/i);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const normalized = Buffer.from(normalizePcm16(new Uint8Array(rawBuffer)));
      return { buffer: wrapPcmAsWav(normalized, sampleRate), contentType: "audio/wav" };
    }
    return { buffer: rawBuffer, contentType: mime };
  } catch {
    return { failure: "network" };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeWithNeuralEdge(
  text: string,
  voiceName: string,
  direction: VoiceDirection
): Promise<Buffer | null> {
  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    // Prosodie SSML : rythme et hauteur selon le profil du locuteur d'origine
    const baseProsody =
      direction.pace === "calm"
        ? { rate: -8, pitch: -2 }
        : direction.pace === "energetic"
          ? { rate: 6, pitch: 3 }
          : { rate: -2, pitch: 0 };
    // Différenciation des intervenants semblables quand le catalogue de voix
    // d'une langue est épuisé : léger décalage de hauteur, stable par personne
    const variantPitch = [0, -6, 5, -10, 9, -14, 13, -18][
      Math.min(direction.voiceVariant ?? 0, 7)
    ];
    // Enfant / senior : hauteur adaptée à la maturité de la voix d'origine
    const agePitch =
      direction.ageGroup === "child" ? 12 : direction.ageGroup === "senior" ? -4 : 0;
    const fmt = (n: number) => `${n >= 0 ? "+" : ""}${n}%`;
    const prosody = {
      rate: fmt(baseProsody.rate),
      pitch: fmt(baseProsody.pitch + variantPitch + agePitch),
    };
    const { audioStream } = tts.toStream(text, prosody);
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const merged = Buffer.concat(chunks);
    return merged.length > 200 ? merged : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/dubbing/tts
 * Moteur vocal studio hybride sans interruption :
 * 1. Gemini 2.5 Flash TTS en priorité
 * 2. Relais automatique instantané & illimité sur Voix Neurales HD (Edge Neural TTS)
 *    si Gemini atteint sa limite 429 — zéro coupure, voix homme/femme/enfant naturelle dans les 12 langues !
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    text?: string;
    gender?: "male" | "female";
    ageGroup?: "child" | "young_adult" | "adult" | "senior";
    pace?: "calm" | "normal" | "energetic";
    tone?: string;
    durationSec?: number;
    targetLang?: string;
    speakerId?: string;
    voiceVariant?: number;
  };

  const text = String(body.text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
  if (!text) {
    return NextResponse.json({ error: "text_required" }, { status: 400 });
  }

  const lang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const spokenText = applyPronunciationLexicon(normalizeForSpeech(text), lang);
  const direction: VoiceDirection = {
    tone: typeof body.tone === "string" ? body.tone.slice(0, 80) : undefined,
    pace: body.pace,
    durationSec:
      typeof body.durationSec === "number" && body.durationSec > 0
        ? Math.min(60, body.durationSec)
        : undefined,
    lang,
    gender: body.gender,
    ageGroup: body.ageGroup,
    voiceVariant:
      typeof body.voiceVariant === "number" && body.voiceVariant > 0
        ? Math.min(7, Math.floor(body.voiceVariant))
        : 0,
  };

  // 1) Tente Gemini TTS
  const geminiVoice = pickGeminiVoice(body.gender, body.ageGroup, body.pace, direction.voiceVariant);
  const geminiRes = await synthesizeWithGemini(spokenText, geminiVoice, direction);
  if ("buffer" in geminiRes) {
    return new NextResponse(new Uint8Array(geminiRes.buffer), {
      status: 200,
      headers: {
        "Content-Type": geminiRes.contentType,
        "X-Viraltor-TTS-Engine": `gemini-${geminiVoice}`,
        "Cache-Control": "no-store",
      },
    });
  }

  // 2) Relais automatique illimité sur Voix Neurale HD adaptée (sexe + âge + langue)
  const neuralVoice = pickNeuralVoice(lang, body.gender, body.ageGroup, direction.voiceVariant);
  const neuralBuf = await synthesizeWithNeuralEdge(spokenText, neuralVoice, direction);
  if (neuralBuf) {
    return new NextResponse(new Uint8Array(neuralBuf), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "X-Viraltor-TTS-Engine": `neural-${neuralVoice}`,
        "Cache-Control": "no-store",
      },
    });
  }

  const reason = "failure" in geminiRes ? geminiRes.failure : "unavailable";
  return NextResponse.json(
    { error: reason === "quota_daily" ? "quota_exceeded" : reason === "rate_limit_minute" ? "rate_limited" : reason === "permission" ? "provider_permission" : "tts_unavailable", reason },
    { status: reason === "quota_daily" || reason === "rate_limit_minute" ? 429 : reason === "permission" ? 403 : 502 }
  );
}
