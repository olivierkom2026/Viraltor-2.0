/**
 * Classification prouvée des erreurs fournisseur (audit 31/12/2026).
 *
 * Avant : tout 403/429 devenait « quota / crédits épuisés » sans lire
 * le corps d'erreur. Un 403 permission (modèle non autorisé, API non
 * activée, clé restreinte) et un 429 par minute étaient donc affichés
 * comme des crédits journaliers épuisés, état terminal, second modèle
 * jamais essayé. Olivier a douté, à raison : ce n'était pas prouvé.
 *
 * Ici on lit le corps d'erreur (jamais la clé, jamais le prompt),
 * on journalise les seuls champs sûrs (fournisseur, modèle, statut,
 * code/statut d'erreur, quotaId/quotaMetric, délai de reprise) et on
 * ne conclut « quota_daily » (seul cas crédits épuisés terminal) que
 * si le corps le prouve (quotaId/métrique journalier ou message
 * explicite par jour).
 */

export type ProviderFailure =
  | "quota_daily"
  | "rate_limit_minute"
  | "permission"
  | "network"
  | "unavailable";

export type ProviderErrorInfo = {
  failure: ProviderFailure;
  httpStatus: number;
  /** error.status (Google) ou error.type/code (Groq), sans message libre. */
  providerCode: string | null;
  quotaIds: string[];
  retryAfterSec: number | null;
};

const DAILY_RE =
  /per\s*day|perday|daily|requestsperday|generate\w*perday|\brpd\b|quota.*\bday\b/i;
const MINUTE_RE =
  /per\s*minute|perminute|requestsperminute|tokensperminute|\brpm\b|\btpm\b/i;
const PERMISSION_RE =
  /permission_denied|permission denied|api key not valid|api_key_invalid|not authorized|unauthorized|forbidden|billing|not enabled|has not been used|is disabled/i;

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null;
}

/** "12.5s" (Google RetryInfo), "12" ou date HTTP (Retry-After). */
export function parseRetryAfterSec(
  retryDelay: string | null,
  retryAfterHeader: string | null
): number | null {
  if (retryDelay) {
    const m = retryDelay.match(/^([\d.]+)s$/);
    if (m) return Math.ceil(Number(m[1]));
  }
  if (retryAfterHeader) {
    const secs = Number(retryAfterHeader);
    if (Number.isFinite(secs) && secs >= 0) return Math.ceil(secs);
    const when = Date.parse(retryAfterHeader);
    if (Number.isFinite(when)) {
      return Math.max(0, Math.ceil((when - Date.now()) / 1000));
    }
  }
  return null;
}

/**
 * Classification pure (testable sans appel API) à partir du statut
 * HTTP et du corps d'erreur déjà parsé (ou null si illisible).
 */
export function classifyProviderError(
  httpStatus: number,
  body: unknown,
  retryAfterHeader: string | null = null
): ProviderErrorInfo {
  const root = asRecord(body);
  const error = asRecord(root?.error) ?? root;
  const providerCode =
    str(error?.status) ?? str(error?.code) ?? str(error?.type) ?? null;
  const message = str(error?.message) ?? "";

  const quotaIds: string[] = [];
  let retryDelay: string | null = null;
  const details = Array.isArray(error?.details) ? error.details : [];
  for (const raw of details) {
    const detail = asRecord(raw);
    if (!detail) continue;
    const type = str(detail["@type"]) ?? "";
    if (/QuotaFailure/i.test(type)) {
      const violations = Array.isArray(detail.violations)
        ? detail.violations
        : [];
      for (const rawViolation of violations) {
        const violation = asRecord(rawViolation);
        if (!violation) continue;
        for (const key of ["quotaId", "quotaMetric"] as const) {
          const value = str(violation[key]);
          if (value && !quotaIds.includes(value)) quotaIds.push(value);
        }
      }
    }
    if (/RetryInfo/i.test(type)) {
      retryDelay = str(detail.retryDelay) ?? retryDelay;
    }
  }

  const retryAfterSec = parseRetryAfterSec(retryDelay, retryAfterHeader);
  const evidence = [...quotaIds, providerCode ?? "", message].join(" ");
  const provenDaily = DAILY_RE.test(evidence);
  const provenMinute = MINUTE_RE.test(evidence);

  let failure: ProviderFailure;
  if (provenDaily && (httpStatus === 429 || httpStatus === 403)) {
    // Seul cas prouvé « crédits journaliers épuisés ».
    failure = "quota_daily";
  } else if (httpStatus === 429) {
    // 429 sans preuve journalière : limite temporaire (par minute ou
    // inconnue), jamais affichée comme crédits épuisés.
    failure = "rate_limit_minute";
    void provenMinute;
  } else if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    PERMISSION_RE.test(evidence)
  ) {
    failure = "permission";
  } else {
    failure = "unavailable";
  }

  return { failure, httpStatus, providerCode, quotaIds, retryAfterSec };
}

/**
 * Lit le corps d'erreur d'une réponse fournisseur, le classe et
 * journalise les champs sûrs uniquement : aucun secret, aucun prompt,
 * aucun message libre du fournisseur dans les logs.
 */
export async function readProviderError(
  res: Response,
  provider: string,
  model: string
): Promise<ProviderErrorInfo> {
  let body: unknown = null;
  try {
    const text = (await res.text()).slice(0, 20000);
    body = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    body = null;
  }
  const info = classifyProviderError(
    res.status,
    body,
    res.headers.get("retry-after")
  );
  console.error(
    JSON.stringify({
      event: "viraltor_provider_error",
      provider,
      model,
      httpStatus: info.httpStatus,
      providerCode: info.providerCode,
      quotaIds: info.quotaIds,
      retryAfterSec: info.retryAfterSec,
      failure: info.failure,
    })
  );
  return info;
}

/** Priorité de diagnostic quand plusieurs fournisseurs/modèles échouent. */
export function worseProviderFailure(
  current: ProviderFailure | null,
  next: ProviderFailure | null
): ProviderFailure | null {
  if (!next) return current;
  if (!current) return next;
  const rank: Record<ProviderFailure, number> = {
    quota_daily: 5,
    permission: 4,
    rate_limit_minute: 3,
    network: 2,
    unavailable: 1,
  };
  return rank[next] > rank[current] ? next : current;
}
