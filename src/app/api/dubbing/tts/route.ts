import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;

const TTS_MODELS = [
  "gemini-2.5-flash-preview-tts",
  "gemini-2.5-pro-preview-tts",
] as const;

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
 * Génère une voix studio naturelle HD via Gemini TTS (Flash TTS → retry 429 → Pro TTS fallback).
 * Envoie UNIQUEMENT le texte pur à prononcer pour 0 répétition.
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
    .slice(0, 1200);
  if (!text) {
    return NextResponse.json({ error: "text_required" }, { status: 400 });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "gemini_key_missing" }, { status: 503 });
  }

  const voiceName = pickStudioVoice(body.gender, body.ageGroup, body.pace);
  let lastStatus = 502;
  let lastDetail = "";

  for (const model of TTS_MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 32000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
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

        if (res.status === 429 && attempt === 0) {
          lastStatus = 429;
          await new Promise((r) => setTimeout(r, 3500));
          continue;
        }

        if (!res.ok) {
          lastStatus = res.status;
          lastDetail = (await res.text().catch(() => "")).slice(0, 220);
          break; // essaie le modèle suivant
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
          lastDetail = "empty_inline_audio";
          break;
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
              "X-Viraltor-TTS-Model": model,
              "Cache-Control": "no-store",
            },
          });
        }

        return new NextResponse(new Uint8Array(rawBuffer), {
          status: 200,
          headers: {
            "Content-Type": mime,
            "X-Viraltor-TTS-Model": model,
            "Cache-Control": "no-store",
          },
        });
      } catch (e) {
        lastDetail = e instanceof Error ? e.message : "timeout";
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return NextResponse.json(
    { error: "tts_upstream_error", status: lastStatus, detail: lastDetail },
    { status: 502 }
  );
}
