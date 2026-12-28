/**
 * Vérification des gardes de lecture du doublage (répétitions du test
 * live du 26/12/2026) : normalisation anti-doublons chevauchants, ordre
 * strict, identité stable, anti-rejeu, curseur monotone, priorité TTS.
 * Usage : node scripts/verify-dub-playback.mjs
 */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "viraltor-dub-playback-"));
for (const name of ["voice-text", "dub-playback"]) {
  const source = readFileSync(join(root, `src/lib/viraltor/${name}.ts`), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(join(dir, `${name}.mjs`), outputText.replace("./voice-text", "./voice-text.mjs"));
}
const { segmentKey, normalizeSegmentsForPlayback, canPlaySegment, prioritizeSegmentIndexes, cleanCachedDubSegments, dubSegmentsCacheKey, dubLangFromCacheKey, dubAudioCacheKey } =
  await import(join(dir, "dub-playback.mjs"));

const seg = (startSec, endSec, text, speakerId = "S1") => ({ startSec, endSec, text, speakerId });

// 1) Doublon chevauchant (même passage décrit deux fois) : un seul survit
{
  const out = normalizeSegmentsForPlayback([
    seg(0, 8, "Voici le secret des produits gagnants"),
    seg(1, 9, "Voici le secret des produits gagnants"),
    seg(9, 16, "Ensuite on choisit le fournisseur"),
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].startSec, 0);
  assert.equal(out[1].startSec, 9);
}

// 2) Ordre strict malgré une arrivée désordonnée, aucun chevauchement restant
{
  const out = normalizeSegmentsForPlayback([
    seg(20, 28, "Troisième réplique du débat", "S2"),
    seg(0, 10, "Première réplique du débat", "S1"),
    seg(9, 19, "Deuxième réplique qui chevauche un peu", "S2"),
  ]);
  assert.deepEqual(out.map((s) => s.startSec), [0, 9, 20]);
  for (let i = 1; i < out.length; i++) {
    assert.ok(out[i].startSec >= out[i - 1].endSec, "aucun chevauchement");
  }
}

// 3) Refrain repris plus tard : conservé ; doublon adjacent : supprimé
{
  const out = normalizeSegmentsForPlayback([
    seg(0, 6, "On répète le refrain ensemble"),
    seg(6.5, 12, "On répète le refrain ensemble"),
    seg(120, 126, "On répète le refrain ensemble"),
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[1].startSec, 120);
}

// 4) Deux intervenants qui se chevauchent vraiment : conservés, fin bornée
{
  const out = normalizeSegmentsForPlayback([
    seg(0, 10, "Je pense que le marché va monter", "S1"),
    seg(6, 14, "Non je ne suis pas du tout d'accord", "S2"),
  ]);
  assert.equal(out.length, 2);
  assert.ok(out[0].endSec <= 6);
}

// 5) Identité stable indépendante de l'index + anti-rejeu + curseur monotone
{
  const a = seg(30, 38, "Réplique stable");
  assert.equal(segmentKey(a), segmentKey({ ...a }));
  const played = new Set([segmentKey(a)]);
  assert.equal(canPlaySegment(a, played, 30), false, "déjà joué : jamais rejoué");
  assert.equal(canPlaySegment(seg(10, 18, "Ancienne réplique"), new Set(), 30), false, "avant le curseur");
  assert.equal(canPlaySegment(seg(38, 46, "Réplique suivante"), played, 30), true);
}

// 6) Priorité TTS : segments à venir (position de lecture) d'abord
{
  const segments = [seg(0, 8, "a"), seg(8, 16, "b"), seg(16, 24, "c"), seg(24, 32, "d")];
  assert.deepEqual(prioritizeSegmentIndexes(segments, 15), [1, 2, 3, 0]);
  assert.deepEqual(prioritizeSegmentIndexes(segments, 0), [0, 1, 2, 3]);
}

// 7) Cache ancien dupliqué : phrase répétée noyée dans des segments longs
{
  const out = cleanCachedDubSegments([
    seg(0, 6, "Chuck Norris est un combattant. Il a gagné six titres mondiaux."),
    seg(6, 12, "Chuck Norris est un combattant. Bruce Lee est mort à trente-deux ans."),
    seg(12, 18, "Chuck Norris est un combattant."),
    seg(60, 66, "Chuck Norris est un combattant."),
  ]);
  // Le 2e segment apporte une phrase neuve majoritaire : conservé.
  // Le 3e répète à 100 % dans les 30 s : supprimé. À 60 s : refrain conservé.
  assert.deepEqual(out.map((x) => x.startSec), [0, 6, 60]);
}

// 8) Clés de cache versionnées v3 (prudence audit 28/12, historique/bibliothèque intacts)
{
  assert.equal(dubSegmentsCacheKey("fr"), "v3:fr");
  assert.equal(dubLangFromCacheKey("v3:es"), "es");
  assert.equal(dubLangFromCacheKey("fr"), null);
  assert.equal(dubLangFromCacheKey("v2:fr"), null);
  assert.ok(dubAudioCacheKey("vid", "fr", "k", "v").startsWith("v3:vid:fr:"));
}

// 9) Quasi-doublon fenêtre courte, intervenant différent (speakerId
// changé après extension du registre) : supprimé ; refrain tardif gardé
{
  const out = cleanCachedDubSegments([
    seg(0, 6, "L'indice d'enseignabilité comprend deux éléments", "S1"),
    seg(8, 14, "L'indice d'enseignabilité comprend deux éléments", "S7"),
    seg(70, 76, "L'indice d'enseignabilité comprend deux éléments", "S7"),
  ]);
  assert.deepEqual(out.map((x) => x.startSec), [0, 70]);
}

console.log("verify-dub-playback: OK (doublons chevauchants, ordre strict, anti-rejeu, curseur, priorité, cache v3 nettoyé)");
