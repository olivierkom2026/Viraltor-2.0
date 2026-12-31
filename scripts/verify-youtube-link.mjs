/**
 * Vérification du parseur de liens YouTube collés dans la recherche
 * (demande d'Olivier, 31/12/2026). Aucun appel API.
 * Usage : node scripts/verify-youtube-link.mjs
 */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "viraltor-youtube-link-"));
const source = readFileSync(join(root, "src/lib/viraltor/youtube-link.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(dir, "youtube-link.mjs"), outputText);
const { parseYouTubeVideoId } = await import(join(dir, "youtube-link.mjs"));

const ID = "tf8QaMF61HM"; // vidéo Kevin Trudeau, cas récurrent d'Olivier

// Formats de lien acceptés
assert.equal(parseYouTubeVideoId(`https://youtu.be/${ID}`), ID);
assert.equal(parseYouTubeVideoId(`https://youtu.be/${ID}?si=abc123&t=42`), ID);
assert.equal(parseYouTubeVideoId(`https://www.youtube.com/watch?v=${ID}`), ID);
assert.equal(
  parseYouTubeVideoId(`https://www.youtube.com/watch?v=${ID}&list=PLxyz&index=3&t=1m2s`),
  ID
);
assert.equal(parseYouTubeVideoId(`https://youtube.com/watch?v=${ID}`), ID);
assert.equal(parseYouTubeVideoId(`https://m.youtube.com/watch?v=${ID}`), ID);
assert.equal(parseYouTubeVideoId(`https://music.youtube.com/watch?v=${ID}`), ID);
assert.equal(parseYouTubeVideoId(`https://www.youtube.com/shorts/${ID}`), ID);
assert.equal(parseYouTubeVideoId(`https://www.youtube.com/live/${ID}?feature=share`), ID);
assert.equal(parseYouTubeVideoId(`https://www.youtube.com/embed/${ID}`), ID);
assert.equal(parseYouTubeVideoId(`https://www.youtube-nocookie.com/embed/${ID}`), ID);
assert.equal(parseYouTubeVideoId(`https://www.youtube.com/v/${ID}`), ID);
assert.equal(parseYouTubeVideoId(`www.youtube.com/watch?v=${ID}`), ID);
assert.equal(parseYouTubeVideoId(`youtu.be/${ID}`), ID);
assert.equal(parseYouTubeVideoId(`<https://youtu.be/${ID}>`), ID);
assert.equal(parseYouTubeVideoId(`regarde cette vidéo https://youtu.be/${ID} elle est top`), ID);
assert.equal(parseYouTubeVideoId(ID), ID, "ID seul plausible");

// Requêtes texte : jamais hijackées, recherche multilingue intacte
assert.equal(parseYouTubeVideoId("Kevin Trudeau richesse"), null);
assert.equal(parseYouTubeVideoId("programming"), null, "mot de 11 lettres ≠ ID");
assert.equal(parseYouTubeVideoId("comptabilité OHADA"), null);
assert.equal(parseYouTubeVideoId("comment devenir riche"), null);
assert.equal(parseYouTubeVideoId(""), null);
assert.equal(parseYouTubeVideoId("https://www.youtube.com/results?search_query=kevin"), null);
assert.equal(parseYouTubeVideoId("https://www.youtube.com/@KevinTrudeau"), null);
assert.equal(parseYouTubeVideoId("https://example.com/watch?v=" + ID), null);
assert.equal(parseYouTubeVideoId("https://youtu.be/trop-court"), null);
assert.equal(parseYouTubeVideoId("https://www.youtube.com/watch?v=invalid!!id"), null);

console.log("verify-youtube-link OK");
