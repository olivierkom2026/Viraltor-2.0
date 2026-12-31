/**
 * Vérification de la classification des erreurs fournisseur
 * (audit 31/12/2026 : faux positif « crédits épuisés »).
 * Aucun appel API. Usage : node scripts/verify-provider-error.mjs
 */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "viraltor-provider-error-"));
const source = readFileSync(join(root, "src/lib/viraltor/provider-error.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(dir, "provider-error.mjs"), outputText);
const { classifyProviderError, parseRetryAfterSec, worseProviderFailure } =
  await import(join(dir, "provider-error.mjs"));

const googleQuota = (quotaId, retryDelay) => ({
  error: {
    code: 429,
    status: "RESOURCE_EXHAUSTED",
    message: "Quota exceeded",
    details: [
      {
        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
        violations: [{ quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests", quotaId }],
      },
      ...(retryDelay
        ? [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay }]
        : []),
    ],
  },
});

// 1) Quota journalier prouvé par quotaId : seul cas crédits épuisés
{
  const info = classifyProviderError(
    429,
    googleQuota("GenerateRequestsPerDayPerProjectPerModel-FreeTier", "3600s")
  );
  assert.equal(info.failure, "quota_daily");
  assert.equal(info.providerCode, "RESOURCE_EXHAUSTED");
  assert.equal(info.retryAfterSec, 3600);
  assert.ok(info.quotaIds[0].includes("PerDay"));
}

// 2) Limite par minute : jamais « crédits épuisés »
{
  const info = classifyProviderError(
    429,
    googleQuota("GenerateRequestsPerMinutePerProjectPerModel-FreeTier", "12.5s")
  );
  assert.equal(info.failure, "rate_limit_minute");
  assert.equal(info.retryAfterSec, 13);
}

// 3) 429 sans corps lisible : temporaire, pas journalier inventé
assert.equal(classifyProviderError(429, null).failure, "rate_limit_minute");
assert.equal(
  classifyProviderError(429, { error: { message: "slow down" } }, "30").retryAfterSec,
  30
);

// 4) 403 permission/modèle : jamais crédits, ne se renouvellera pas seul
{
  const info = classifyProviderError(403, {
    error: { code: 403, status: "PERMISSION_DENIED", message: "Model not available" },
  });
  assert.equal(info.failure, "permission");
  assert.equal(info.providerCode, "PERMISSION_DENIED");
}
assert.equal(classifyProviderError(403, null).failure, "permission");
assert.equal(classifyProviderError(401, null).failure, "permission");

// 5) Groq 429 par minute / 403
assert.equal(
  classifyProviderError(429, { error: { code: "rate_limit_exceeded", message: "tokens per minute" } }).failure,
  "rate_limit_minute"
);
assert.equal(classifyProviderError(403, { error: { code: "model_not_found" } }).failure, "permission");

// 6) Autres statuts : indisponible, pas quota
assert.equal(classifyProviderError(500, null).failure, "unavailable");
assert.equal(classifyProviderError(404, null).failure, "unavailable");

// 7) Retry-After / priorité de diagnostic
assert.equal(parseRetryAfterSec("2s", null), 2);
assert.equal(parseRetryAfterSec(null, "45"), 45);
assert.equal(worseProviderFailure("permission", "quota_daily"), "quota_daily");
assert.equal(worseProviderFailure("quota_daily", "permission"), "quota_daily");
assert.equal(worseProviderFailure(null, "network"), "network");

console.log("verify-provider-error: OK");
