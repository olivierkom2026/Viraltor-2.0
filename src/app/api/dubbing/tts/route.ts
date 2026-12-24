import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;

const TTS_MODEL = "gemini-2.5-flash-preview-tts";

/** Encapsule un buffer PCM 16-bit mono (24 kHz) dans un conteneur WAV standard */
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

function pickStudioVoice(gender?: string, ageGroup?: string, pace?: string): string {
  if (gender === "female") {
    if (ageGroup === "child") return "Leda";
    if (ageGroup === "senior") return "Kore";
    return pace === "energetic" || ageGroup === "young_adult" ? "Zephyr" : "Aoede";
  }
  if (ageGroup === "child") return "Puck";
  if (ageGroup === "senior") return "Orus";
  return pace === "energetic" || ageGroup === "young_adult" ? "Puck" : "Charon";
}

/**
 * POST /api/dubbing/tts
 * Génère une voix studio naturelle HD via Gemini 2.5 Flash TTS.
 * IMPORTANT : envoie UNIQUEMENT le texte pur à prononcer (zéro instruction parasite
 * dans le texte) afin d'éliminer 100 % des répétitions ou bégaiements TTS.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    text?: string;
    gender?: "male" | "female";
    ageGroup?: "child" | "young_adult" | "adult" | "senior";
    pace?: "calm" | "normal" | "energetic";
  };

  const text = String(body.text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 650);
  if (!text) {
    return NextResponse.json({ error: "text_required" }, { status: 400 });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "gemini_key_missing" }, { status: 503 });
  }

  const voiceName = pickStudioVoice(body.gender, body.ageGroup, body.pace);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent?key=${encodeURIComponent(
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

    if (!res.ok) {
      return NextResponse.json({ error: "tts_upstream_error" }, { status: 502 });
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
          }>;
        };
      }>;
    };

    const inline = json.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) {
      return NextResponse.json({ error: "tts_empty_audio" }, { status: 502 });
    }

    const rawBuffer = Buffer.from(inline.data, "base64");
    const mime = inline.mimeType || "audio/L16;codec=pcm;rate=24000";

    if (/pcm|L16/i.test(mime)) {
      const rateMatch = mime.match(/rate=(\d+)/i);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const wavBuffer = wrapPcmAsWav(rawBuffer, sampleRate);
      return new NextResponse(new Uint8Array(wavBuffer), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "Cache-Control": "no-store",
        },
      });
    }

    return new NextResponse(new Uint8Array(rawBuffer), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "tts_timeout" }, { status: 504 });
  } finally {
    clearTimeout(timer);
  }
}
