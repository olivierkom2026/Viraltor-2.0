const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"] as const;
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile";

export type ViraltorAIResult = {
  text: string;
  provider: "gemini" | "groq";
  model: string;
  watchedVideo: boolean;
};

type CallOptions = {
  system: string;
  prompt: string;
  history?: { role: "user" | "assistant"; content: string }[];
  youtubeUrl?: string;
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
};

async function callGeminiOnce(
  model: string,
  apiKey: string,
  opts: CallOptions,
  includeVideo: boolean
): Promise<string | null> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const contents: Array<{
    role: "user" | "model";
    parts: Array<{ text?: string; fileData?: { fileUri: string } }>;
  }> = [];

  if (opts.history && opts.history.length > 0) {
    for (const msg of opts.history.slice(-6)) {
      contents.push({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content.slice(0, 1200) }],
      });
    }
  }

  const userParts: Array<{ text?: string; fileData?: { fileUri: string } }> = [];
  if (includeVideo && opts.youtubeUrl) {
    userParts.push({ fileData: { fileUri: opts.youtubeUrl } });
  }
  userParts.push({ text: opts.prompt });
  contents.push({ role: "user", parts: userParts });

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents,
    generationConfig: {
      temperature: opts.temperature ?? 0.3,
      maxOutputTokens: opts.maxTokens ?? 900,
      ...(opts.jsonMode ? { responseMimeType: "application/json" } : {}),
    },
  };

  const controller = new AbortController();
  const timeout = opts.timeoutMs ?? (includeVideo ? 28000 : 14000);
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = json.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim();
    return text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq(opts: CallOptions): Promise<string | null> {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) return null;

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: opts.system },
  ];
  if (opts.history && opts.history.length > 0) {
    for (const msg of opts.history.slice(-6)) {
      messages.push({ role: msg.role, content: msg.content.slice(0, 1200) });
    }
  }
  messages.push({ role: "user", content: opts.prompt });

  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${groqKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: opts.temperature ?? 0.3,
        max_tokens: opts.maxTokens ?? 900,
        ...(opts.jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages,
      }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return json.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Moteur IA unifié Viraltor :
 * 1. Gemini Flash Lite en priorité (avec analyse vidéo YouTube native quand youtubeUrl est fourni)
 * 2. Retry Gemini sans vidéo si la vidéo YouTube est restreinte/inaccessible
 * 3. Fallback automatique Groq Llama 3.3 70B pour zéro interruption de service
 */
export async function callViraltorAI(opts: CallOptions): Promise<ViraltorAIResult | null> {
  const geminiKey = process.env.GEMINI_API_KEY;

  if (geminiKey) {
    for (const model of GEMINI_MODELS) {
      if (opts.youtubeUrl) {
        const withVideo = await callGeminiOnce(model, geminiKey, opts, true);
        if (withVideo) {
          return { text: withVideo, provider: "gemini", model, watchedVideo: true };
        }
      }
      const textOnly = await callGeminiOnce(model, geminiKey, opts, false);
      if (textOnly) {
        return { text: textOnly, provider: "gemini", model, watchedVideo: false };
      }
    }
  }

  const groqText = await callGroq(opts);
  if (groqText) {
    return { text: groqText, provider: "groq", model: GROQ_MODEL, watchedVideo: false };
  }

  return null;
}
