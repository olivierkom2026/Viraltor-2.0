/**
 * Vérification de l'historique (recherches + visionnage), sans clés API :
 * ajout, déduplication/remontée, bornes, effacement, migration v1.
 * Usage : node scripts/verify-history.mjs
 */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(join(root, "src/lib/viraltor/history.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const tmp = join(mkdtempSync(join(tmpdir(), "viraltor-history-")), "history.mjs");
writeFileSync(tmp, outputText);
const {
  MAX_SEARCH_HISTORY,
  MAX_WATCH_HISTORY,
  addSearchHistory,
  addWatchHistory,
  removeSearchHistory,
  removeWatchHistory,
  parseSearchHistory,
  parseWatchHistory,
} = await import(tmp);

// Recherches : ajout en tête + déduplication insensible à la casse/espaces
{
  let list = [];
  list = addSearchHistory(list, { query: "produits gagnants", at: 1, resultCount: 50 });
  list = addSearchHistory(list, { query: "apprendre Excel", at: 2, resultCount: 42 });
  list = addSearchHistory(list, { query: "  Produits   Gagnants ", at: 3, resultCount: 48 });
  assert.equal(list.length, 2);
  assert.equal(list[0].query, "Produits   Gagnants");
  assert.equal(list[0].resultCount, 48);
  assert.equal(list[1].query, "apprendre Excel");
}

// Recherches : borne à 50, les plus anciennes sortent
{
  let list = [];
  for (let i = 0; i < 70; i++) {
    list = addSearchHistory(list, { query: `q${i}`, at: i, resultCount: i });
  }
  assert.equal(list.length, MAX_SEARCH_HISTORY);
  assert.equal(list[0].query, "q69");
  assert.equal(list[list.length - 1].query, "q20");
}

// Visionnage : déduplication par videoId + remontée + borne à 100
{
  const video = (id) => ({ videoId: id, originalTitle: `T${id}` });
  let list = [];
  list = addWatchHistory(list, { video: video("a"), at: 1, dubLang: "fr" });
  list = addWatchHistory(list, { video: video("b"), at: 2 });
  list = addWatchHistory(list, { video: video("a"), at: 3, dubLang: "es" });
  assert.equal(list.length, 2);
  assert.equal(list[0].video.videoId, "a");
  assert.equal(list[0].dubLang, "es");

  for (let i = 0; i < 130; i++) {
    list = addWatchHistory(list, { video: video(`v${i}`), at: i });
  }
  assert.equal(list.length, MAX_WATCH_HISTORY);
  assert.equal(list[0].video.videoId, "v129");
}

// Effacement par élément
{
  const searches = [
    { query: "un", at: 1, resultCount: 1 },
    { query: "deux", at: 2, resultCount: 2 },
  ];
  assert.deepEqual(removeSearchHistory(searches, " UN ").map((e) => e.query), ["deux"]);
  const watch = [
    { video: { videoId: "a" }, at: 1 },
    { video: { videoId: "b" }, at: 2 },
  ];
  assert.deepEqual(removeWatchHistory(watch, "a").map((e) => e.video.videoId), ["b"]);
}

// Migration ancien format v1 (liste de chaînes) + robustesse
{
  const migrated = parseSearchHistory(JSON.stringify(["excel", "python", "Excel"]));
  assert.equal(migrated.length, 2);
  assert.equal(migrated[0].query, "excel");
  assert.equal(migrated[0].at, 0);
  assert.equal(migrated[0].resultCount, null);

  assert.deepEqual(parseSearchHistory(null), []);
  assert.deepEqual(parseSearchHistory("{cassé"), []);
  assert.deepEqual(parseWatchHistory("pas du json"), []);
  const watch = parseWatchHistory(
    JSON.stringify([
      { video: { videoId: "x" }, at: 5 },
      { video: { videoId: "x" }, at: 6 },
      { video: {}, at: 7 },
      "junk",
    ])
  );
  assert.equal(watch.length, 1);
  assert.equal(watch[0].at, 5);
}

console.log("verify-history: OK (ajout, déduplication, bornes 50/100, effacement, migration v1)");
