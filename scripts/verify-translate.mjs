/**
 * Vérification de la traduction de TOUTES les solutions affichées,
 * sans clés API : 50 titres simulés, lots, cache, application complète.
 * Usage : node scripts/verify-translate.mjs
 */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(join(root, "src/lib/viraltor/translate.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const tmp = join(mkdtempSync(join(tmpdir(), "viraltor-translate-")), "translate.mjs");
writeFileSync(tmp, outputText);
const {
  TRANSLATE_CHUNK_SIZE,
  chunkArray,
  planTranslation,
  applyTranslations,
  translationCacheKey,
  isTitleTranslated,
} = await import(tmp);

// 50 solutions comme un scan Viraltor complet
const results = Array.from({ length: 50 }, (_, i) => ({
  videoId: `vid${i}`,
  originalTitle: `Original title ${i}`,
  originalLang: "en",
  translatedTitle: `Original title ${i}`,
  aiSummary: `Summary ${i}`,
  sentimentReason: `Reason ${i}`,
  isTranslated: false,
}));

// 1) Aucune limite à 15 : les 50 sont planifiées, en lots couvrant tout
{
  const cache = new Map();
  const { cached, missing } = planTranslation(results, cache, "fr");
  assert.equal(cached.size, 0);
  assert.equal(missing.length, 50);
  const chunks = chunkArray(missing, TRANSLATE_CHUNK_SIZE);
  assert.equal(chunks.flat().length, 50);
  assert.ok(chunks.every((c) => c.length <= TRANSLATE_CHUNK_SIZE));
}

// 2) Application complète : les 50 titres changent, pas seulement les premiers
{
  const map = new Map(
    results.map((r) => [
      r.videoId,
      {
        videoId: r.videoId,
        translatedTitle: `Titre traduit ${r.videoId}`,
        aiSummary: "Résumé traduit",
        sentimentReason: "Avis traduit",
      },
    ])
  );
  const out = applyTranslations(results, map, "fr");
  assert.equal(out.filter((r) => r.translatedTitle.startsWith("Titre traduit")).length, 50);
  assert.ok(out.every((r) => r.isTranslated));
}

// 3) Cache : retour à une langue déjà traduite = rien à redemander ;
//    autre langue = tout à traduire ; cache partiel = seuls les manquants
{
  const cache = new Map();
  for (const r of results.slice(0, 20)) {
    cache.set(translationCacheKey(r.videoId, "fr"), {
      videoId: r.videoId,
      translatedTitle: "Déjà traduit",
      aiSummary: "",
      sentimentReason: "",
    });
  }
  const planFr = planTranslation(results, cache, "fr");
  assert.equal(planFr.cached.size, 20);
  assert.equal(planFr.missing.length, 30);
  const planEs = planTranslation(results, cache, "es");
  assert.equal(planEs.cached.size, 0);
  assert.equal(planEs.missing.length, 50);
}

// 4) Doublons de videoId : jamais demandés deux fois
{
  const dup = [...results.slice(0, 5), ...results.slice(0, 5)];
  const { missing } = planTranslation(dup, new Map(), "fr");
  assert.equal(missing.length, 5);
}

console.log("verify-translate: OK (50/50 titres, lots, cache, déduplication)");

// 4) Badge honnête : seulement si le titre est réellement traduit dans la langue
{
  const base = {
    originalTitle: "Winning products",
    translatedTitle: "Winning products",
    isTranslated: true,
    translatedLang: undefined,
  };
  assert.equal(isTitleTranslated(base, "fr"), false, "titre encore original : pas de badge");
  assert.equal(
    isTitleTranslated({ ...base, translatedTitle: "Produits gagnants", translatedLang: "fr" }, "fr"),
    true
  );
  assert.equal(
    isTitleTranslated({ ...base, translatedTitle: "Produits gagnants", translatedLang: "fr" }, "es"),
    false,
    "ancienne langue pendant la progression : pas de badge"
  );
  assert.equal(
    isTitleTranslated({ ...base, translatedTitle: "Productos ganadores", translatedLang: "es" }, "es"),
    true
  );
  assert.equal(
    isTitleTranslated(
      { ...base, originalLang: "es", translatedTitle: "Productos ganadores", translatedLang: "es" },
      "es"
    ),
    false,
    "déjà en espagnol à l'origine : pas de badge traduit"
  );
  const applied = applyTranslations(
    [{ ...results[0], translatedLang: "fr" }],
    new Map([[results[0].videoId, { videoId: results[0].videoId, translatedTitle: "Productos", aiSummary: "Resumen", sentimentReason: "Opinión" }]]),
    "es"
  );
  assert.equal(applied[0].translatedLang, "es");
  assert.equal(applied[0].aiSummary, "Resumen", "résumé retraduit avec le titre");
}
console.log("verify-translate: badge honnête + résumé retraduit OK");
