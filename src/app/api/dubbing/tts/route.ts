import { NextRequest, NextResponse } from "next/server";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

export const maxDuration = 60;

const GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";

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

function pickNeuralVoice(lang: string, gender?: string, ageGroup?: string): string {
  const set = NEURAL_VOICES[lang] ?? NEURAL_VOICES.fr;
  if (gender === "female") {
    if (ageGroup === "child") return set.femaleChild;
    if (ageGroup === "young_adult") return set.femaleYoung;
    return set.femaleAdult;
  }
  if (ageGroup === "child") return set.maleChild;
  if (ageGroup === "young_adult") return set.maleYoung;
  return set.maleAdult;
}

function pickGeminiVoice(gender?: string, ageGroup?: string, pace?: string): string {
  if (gender === "female") {
    if (ageGroup === "child") return "Leda";
    if (ageGroup === "senior") return "Kore";
    return pace === "energetic" || ageGroup === "young_adult" ? "Zephyr" : "Aoede";
  }
  if (ageGroup === "child") return "Puck";
  if (ageGroup === "senior") return "Orus";
  return pace === "energetic" || ageGroup === "young_adult" ? "Puck" : "Charon";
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
  voiceName: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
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
          contents: [{ parts: [{ text }] }],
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
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
      }>;
    };
    const inline = json.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) return null;

    const rawBuffer = Buffer.from(inline.data, "base64");
    const mime = inline.mimeType || "audio/L16;codec=pcm;rate=24000";
    if (/pcm|L16/i.test(mime)) {
      const rateMatch = mime.match(/rate=(\d+)/i);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      return { buffer: wrapPcmAsWav(rawBuffer, sampleRate), contentType: "audio/wav" };
    }
    return { buffer: rawBuffer, contentType: mime };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeWithNeuralEdge(
  text: string,
  voiceName: string
): Promise<Buffer | null> {
  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text);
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
    targetLang?: string;
  };

  const text = String(body.text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
  if (!text) {
    return NextResponse.json({ error: "text_required" }, { status: 400 });
  }

  const lang = (body.targetLang || "fr").toLowerCase().slice(0, 2);

  // 1) Tente Gemini TTS
  const geminiVoice = pickGeminiVoice(body.gender, body.ageGroup, body.pace);
  const geminiRes = await synthesizeWithGemini(text, geminiVoice);
  if (geminiRes) {
    return new NextResponse(new Uint8Array(geminiRes.buffer), {
      status: 200,
      headers: {
        "Content-Type": geminiRes.contentType,
        "X-Viraltor-TTS-Engine": "gemini-tts",
        "Cache-Control": "no-store",
      },
    });
  }

  // 2) Relais automatique illimité sur Voix Neurale HD adaptée (sexe + âge + langue)
  const neuralVoice = pickNeuralVoice(lang, body.gender, body.ageGroup);
  const neuralBuf = await synthesizeWithNeuralEdge(text, neuralVoice);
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

  return NextResponse.json({ error: "tts_unavailable" }, { status: 502 });
}
