/**
 * Vérification de l'export audio doublé, sans navigateur ni clés API :
 * plan d'assemblage (timecodes, partiel/complet), nom de fichier, WAV.
 * Usage : node scripts/verify-dub-export.mjs
 */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(join(root, "src/lib/viraltor/dub-export.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const tmp = join(mkdtempSync(join(tmpdir(), "viraltor-export-")), "dub-export.mjs");
writeFileSync(tmp, outputText);
const { planDubExport, exportPlaybackRate, dubExportFilename, encodeWavPcm16 } =
  await import(tmp);

const segments = [
  { startSec: 2, endSec: 10 },
  { startSec: 14, endSec: 22 },
  { startSec: 30, endSec: 41 },
];

// Complet : durée = durée vidéo, aucun manquant
{
  const plan = planDubExport(segments, new Set([0, 1, 2]), 60);
  assert.equal(plan.complete, true);
  assert.equal(plan.totalDurationSec, 60);
  assert.deepEqual(plan.missingIndexes, []);
}
// Partiel signalé honnêtement
{
  const plan = planDubExport(segments, new Set([0, 2]), 60);
  assert.equal(plan.complete, false);
  assert.deepEqual(plan.missingIndexes, [1]);
  assert.deepEqual(plan.readyIndexes, [0, 2]);
}
// Vitesse d'export = même calibration prudente que la lecture (0,92–1,12)
assert.equal(exportPlaybackRate(8, 8), 1);
assert.equal(exportPlaybackRate(16, 8), 1.25);
assert.equal(exportPlaybackRate(4, 8), 0.92);
// Nom de fichier clair, partiel marqué
assert.equal(
  dubExportFilename("Produits Gagnants E-commerce !", "fr", false),
  "produits-gagnants-e-commerce-doublage-fr.wav"
);
assert.ok(dubExportFilename("Test", "es", true).endsWith("-partiel.wav"));
// WAV valide : en-tête RIFF, taille cohérente, silence préservé
{
  const samples = new Float32Array(24000); // 1 s de silence
  samples[12000] = 0.5;
  const wav = encodeWavPcm16(samples, 24000);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF");
  assert.equal(wav.length, 44 + 24000 * 2);
  const view = new DataView(wav.buffer, wav.byteOffset, wav.length);
  assert.equal(view.getInt16(44, true), 0); // silence au début
  assert.ok(view.getInt16(44 + 12000 * 2, true) > 16000); // pic au bon timecode
}

console.log("verify-dub-export: OK (plan, partiel, vitesse, nom, WAV timecodes)");
