/** Vérification pipeline piste complète (Olivier 31/12). node scripts/verify-dub-pipeline.mjs */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "viraltor-dub-pipeline-"));
const source = readFileSync(join(root, "src/lib/viraltor/dub-pipeline.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(dir, "dub-pipeline.mjs"), outputText);
const { canonicalizeTimeline, dubDifficulty, pipelineProgressPct, durationBudget, measuredPlacement, captionAt } =
  await import(join(dir, "dub-pipeline.mjs"));

const seg = (startSec, endSec, text, extra = {}) => ({ startSec, endSec, text, speakerId: "S1", ...extra });

// Timeline canonique : tri, doublon exact supprimé, aucun chevauchement, gelée
{
  const tl = canonicalizeTimeline(
    [seg(20, 28, "Trois"), seg(0, 10, "Un"), seg(0, 10, "Un"), seg(9, 19, "Deux")],
    30
  );
  assert.deepEqual(tl.segments.map((s) => s.startSec), [0, 9, 20]);
  for (let i = 1; i < tl.segments.length; i++)
    assert.ok(tl.segments[i].startSec >= tl.segments[i - 1].endSec);
  assert.ok(Object.isFrozen(tl.segments[0]));
  assert.equal(tl.complete, true); // début 0, fin 28 >= 30-20
}
// Trou de début / fin tronquée : pas complet, trou franc signalé
{
  const tl = canonicalizeTimeline([seg(75, 80, "Tard"), seg(120, 125, "Loin")], 600);
  assert.equal(tl.complete, false);
  assert.equal(tl.gaps.length, 1);
}
// Difficulté : 9 min mono < 50 min multi enfant/senior
{
  const easy = dubDifficulty([seg(0, 5, "a")], [{ id: "S1", gender: "male", ageGroup: "adult" }], 540);
  const hardSegs = Array.from({ length: 300 }, (_, i) =>
    seg(i * 10, i * 10 + 6, "x", { speakerId: `S${(i % 5) + 1}`, ageGroup: i % 2 ? "child" : "senior", tone: `t${i % 4}` })
  );
  const hard = dubDifficulty(
    hardSegs,
    [
      { id: "S1", gender: "male", ageGroup: "adult", tone: "calm" },
      { id: "S2", gender: "female", ageGroup: "child", tone: "bright" },
      { id: "S3", gender: "female", ageGroup: "senior", tone: "warm" },
      { id: "S4", gender: "male", ageGroup: "young_adult", tone: "energetic" },
      { id: "S5", gender: "female", ageGroup: "adult", tone: "serious" },
    ],
    3000
  );
  assert.ok(hard.score > easy.score, `${hard.score} > ${easy.score}`);
  assert.ok(hard.workUnits > easy.workUnits);
  assert.equal(hard.speakerCount, 5);
}
// Progression réelle : jamais 100 avant assemblage
{
  assert.equal(pipelineProgressPct({ scriptRatio: 0, voiceRatio: 0, assemblyDone: false }), 0);
  assert.equal(pipelineProgressPct({ scriptRatio: 1, voiceRatio: 1, assemblyDone: false }), 85);
  assert.equal(pipelineProgressPct({ scriptRatio: 1, voiceRatio: 1, assemblyDone: true }), 100);
  assert.ok(pipelineProgressPct({ scriptRatio: 0.5, voiceRatio: 0, assemblyDone: false }) < 50);
}
// Budget durée + placement mesuré
{
  assert.equal(durationBudget("un deux trois quatre cinq", 5).fits, true);
  assert.equal(durationBudget(Array(40).fill("mot").join(" "), 5).fits, false);
  const ok = measuredPlacement(5.4, 5);
  assert.ok(ok.rate <= 1.12 && !ok.needsShorter);
  const over = measuredPlacement(9, 5);
  assert.equal(over.needsShorter, true);
  assert.ok(over.overflowSec > 0.6);
}
// Caption sur timeline figée
{
  const tl = canonicalizeTimeline([seg(0, 5, "Un"), seg(10, 15, "Deux")], 20);
  assert.equal(captionAt(tl.segments, 2)?.text, "Un");
  assert.equal(captionAt(tl.segments, 8), null);
  assert.equal(captionAt(tl.segments, 12)?.text, "Deux");
}
console.log("verify-dub-pipeline OK");
