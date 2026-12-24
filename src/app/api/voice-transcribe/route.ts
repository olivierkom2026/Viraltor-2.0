import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"] as const;

/**
 * POST /api/voice-transcribe
 * Transcription vocale professionnelle propulsée par Gemini (audio natif).
 * Reçoit un enregistrement MediaRecorder (audio/webm ou audio/mp4) et renvoie
 * une transcription propre, ponctuée et fidèle dans la langue parlée — 0 coupure prématurée.
 */
export async function POST(request: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "gemini_key_missing" }, { status: 503 });
  }

  const formData = await request.formData().catch(() => null);
  const audioFile = formData?.get("audio");
  const langHint = String(formData?.get("lang") ?? "fr").slice(0, 5);

  if (!(audioFile instanceof Blob) || audioFile.size === 0) {
    return NextResponse.json({ error: "audio_required" }, { status: 400 });
  }

  const arrayBuffer = await audioFile.arrayBuffer();
  const base64Audio = Buffer.from(arrayBuffer).toString("base64");
  const mimeType = (audioFile.type || "audio/webm").split(";")[0];

  for (const model of GEMINI_MODELS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { mimeType, data: base64Audio } },
                  {
                    text: `Transcris fidèlement cet enregistrement audio mot pour mot, avec une ponctuation propre et naturelle (indice langue: ${langHint}). Réponds UNIQUEMENT par le texte transcrit, sans guillemets ni commentaire.`,
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 500,
            },
          }),
          signal: controller.signal,
          cache: "no-store",
        }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim();
      if (text) {
        return NextResponse.json({ text, model });
      }
    } catch {
      // essaie le modèle suivant
    } finally {
      clearTimeout(timer);
    }
  }

  return NextResponse.json({ error: "transcription_failed" }, { status: 502 });
}
