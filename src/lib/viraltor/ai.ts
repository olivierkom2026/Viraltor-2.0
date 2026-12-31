import { geminiVideoClip } from "./dub-pipeline";
import {
  readProviderError,
  worseProviderFailure,
  type ProviderFailure,
} from "./provider-error";

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"] as const;
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "llama-3.3-70b-versatile";

/**
 * Taxonomie prouvée par le corps d'erreur fournisseur (31/12/2026) :
 * quota_daily = seul cas « crédits épuisés » ; rate_limit_minute et
 * permission ne doivent jamais être affichés comme des crédits.
 */
export type ViraltorAIFailure = ProviderFailure;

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
  /** Analyse vidéo obligatoire : aucun repli texte/Groq aveugle. */
  requireWatchedVideo?: boolean;
  /** Fenêtre d'analyse : clipping natif Gemini, modèle voit seulement la tranche. */
  videoClip?: { startSec: number; endSec: number };
};

async function callGeminiOnce(
  model: string,
  apiKey: string,
  opts: CallOptions,
  includeVideo: boolean,
  useClip = true
): Promise<{ text: string | null; failure: ViraltorAIFailure | null; httpStatus?: number }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  type GeminiPart = {
    text?: string;
    fileData?: { fileUri: string };
    videoMetadata?: { startOffset: string; endOffset: string };
  };
  const contents: Array<{ role: "user" | "model"; parts: GeminiPart[] }> = [];

  if (opts.history && opts.history.length > 0) {
    for (const msg of opts.history.slice(-6)) {
      contents.push({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content.slice(0, 1200) }],
      });
    }
  }

  const userParts: GeminiPart[] = [];
  if (includeVideo && opts.youtubeUrl) {
    const clip =
      useClip && opts.videoClip
        ? geminiVideoClip(opts.videoClip.startSec, opts.videoClip.endSec)
        : null;
    userParts.push({
      fileData: { fileUri: opts.youtubeUrl },
      ...(clip ? { videoMetadata: clip } : {}),
    });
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
    if (!res.ok) {
      // Lire le corps d'erreur : 403 permission et 429 par minute ne
      // sont pas des crédits journaliers épuisés (audit 31/12/2026).
      const info = await readProviderError(res, "gemini", model);
      return { text: null, failure: info.failure, httpStatus: res.status };
    }
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const text = json.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim();
    return { text: text || null, failure: text ? null : "unavailable" };
  } catch {
    return { text: null, failure: "network" };
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq(opts: CallOptions): Promise<{ text: string | null; failure: ViraltorAIFailure | null }> {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) return { text: null, failure: "unavailable" };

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
    if (!res.ok) {
      const info = await readProviderError(res, "groq", GROQ_MODEL);
      return { text: null, failure: info.failure };
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content?.trim() || null;
    return { text, failure: text ? null : "unavailable" };
  } catch {
    return { text: null, failure: "network" };
  }
}

/**
 * Moteur IA unifié Viraltor :
 * 1. Gemini Flash Lite en priorité (avec analyse vidéo YouTube native quand youtubeUrl est fourni)
 * 2. Retry Gemini sans vidéo si la vidéo YouTube est restreinte/inaccessible
 * 3. Fallback automatique Groq Llama 3.3 70B pour zéro interruption de service
 */
export async function callViraltorAIWithStatus(
  opts: CallOptions
): Promise<{ result: ViraltorAIResult | null; failure: ViraltorAIFailure | null }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  let failure: ViraltorAIFailure | null = null;
  const note = (f: ViraltorAIFailure | null) => {
    failure = worseProviderFailure(failure, f);
  };

  if (geminiKey) {
    for (const model of GEMINI_MODELS) {
      if (opts.youtubeUrl) {
        let withVideo = await callGeminiOnce(model, geminiKey, opts, true);
        if (!withVideo.text && withVideo.httpStatus === 400 && opts.videoClip) {
          // Fournisseur refuse le champ clipping : repli même modèle
          // sans clipping, raison réelle conservée si ça échoue aussi.
          withVideo = await callGeminiOnce(model, geminiKey, opts, true, false);
        }
        if (withVideo.text) {
          return { result: { text: withVideo.text, provider: "gemini", model, watchedVideo: true }, failure: null };
        }
        note(withVideo.failure);
        // Ne jamais s'arrêter au premier modèle sur 403/429 : le
        // refus peut être propre à ce modèle (permission, limite par
        // minute, quota journalier par modèle) et le second modèle
        // peut réussir. C'était le faux positif « crédits épuisés »
        // du 31/12/2026 : gemini-3.5-flash-lite refusé, tout mourait.
      }
      // Analyse de tranche : un modèle qui n'a pas regardé/écouté la
      // vidéo ne peut pas conclure « aucune parole » (retest Kevin
      // 29/12 : faux noSpeech, quota non affiché). On remonte la
      // raison réelle (quota/réseau/indisponible) au lieu d'inventer.
      if (opts.requireWatchedVideo && opts.youtubeUrl) continue;
      const textOnly = await callGeminiOnce(model, geminiKey, opts, false);
      if (textOnly.text) {
        return { result: { text: textOnly.text, provider: "gemini", model, watchedVideo: false }, failure: null };
      }
      note(textOnly.failure);
      // Idem : essayer le modèle suivant avant de conclure.
    }
  }

  if (opts.requireWatchedVideo && opts.youtubeUrl) {
    return { result: null, failure: failure ?? "unavailable" };
  }
  const groq = await callGroq(opts);
  if (groq.text) {
    return { result: { text: groq.text, provider: "groq", model: GROQ_MODEL, watchedVideo: false }, failure: null };
  }
  note(groq.failure);
  return { result: null, failure: failure ?? "unavailable" };
}

export async function callViraltorAI(opts: CallOptions): Promise<ViraltorAIResult | null> {
  const { result } = await callViraltorAIWithStatus(opts);
  return result;
}
