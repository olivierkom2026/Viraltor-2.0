/**
 * Vérification anti-répétition + normalisation douce, sans clés API.
 * Usage : node scripts/verify-voice.mjs
 */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
async function loadLib(name) {
  const source = readFileSync(join(root, `src/lib/viraltor/${name}.ts`), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const tmp = join(mkdtempSync(join(tmpdir(), `viraltor-${name}-`)), `${name}.mjs`);
  writeFileSync(tmp, outputText);
  return import(tmp);
}
const { dedupeRepeatedPhrases, isNearDuplicateText, filterAdjacentDuplicates, isGenericDubText, filterGenericSegments } =
  await loadLib("voice-text");
const { normalizePcm16 } = await loadLib("audio-normalize");

// 1) Phrase répétée immédiatement -> une seule fois
assert.equal(
  dedupeRepeatedPhrases("Voici le secret. Voici le secret. On commence maintenant."),
  "Voici le secret. On commence maintenant."
);
// 2) Clause répétée (boucle) -> supprimée, répétition expressive courte conservée
assert.equal(
  dedupeRepeatedPhrases("il faut vraiment tester ce produit il faut vraiment tester ce produit"),
  "il faut vraiment tester ce produit"
);
assert.equal(dedupeRepeatedPhrases("C'est très très bien."), "C'est très très bien.");
// 3) Quasi-doublons (casse/ponctuation/accents)
assert.ok(isNearDuplicateText("Voici le secret du succès !", "voici le secret du succes"));
assert.ok(!isNearDuplicateText("Voici le secret du succès", "Passons maintenant à la pratique"));
// 4) Frontière de tranche : doublon adjacent filtré, refrain tardif conservé
{
  const existing = [{ startSec: 110, endSec: 118, text: "On se retrouve après la pause.", speakerId: "S1" }];
  const incoming = [
    { startSec: 120, endSec: 128, text: "On se retrouve après la pause !", speakerId: "S1" },
    { startSec: 130, endSec: 138, text: "Bienvenue dans la deuxième partie.", speakerId: "S1" },
    { startSec: 300, endSec: 308, text: "On se retrouve après la pause.", speakerId: "S1" },
  ];
  const kept = filterAdjacentDuplicates(existing, incoming);
  assert.equal(kept.length, 2);
  assert.equal(kept[1].startSec, 300);
}
// 5) Normalisation : signal faible amplifié vers la cible, pic contenu, silence intact
{
  const quiet = new Uint8Array(4800);
  const view = new DataView(quiet.buffer);
  for (let i = 0; i < 2400; i++) view.setInt16(i * 2, Math.round(Math.sin(i / 10) * 0.02 * 32767), true);
  const out = normalizePcm16(quiet);
  const outView = new DataView(out.buffer, out.byteOffset, out.length);
  let peak = 0, sum = 0;
  for (let i = 0; i < 2400; i++) {
    const s = outView.getInt16(i * 2, true) / 32768;
    peak = Math.max(peak, Math.abs(s));
    sum += s * s;
  }
  const rms = Math.sqrt(sum / 2400);
  // Gain prudent plafonné à +6 dB : RMS doublé environ, jamais forcé
  assert.ok(rms > 0.025, `RMS amplifié (${rms})`);
  assert.ok(peak <= 1, `pic contenu (${peak})`);
  const silence = new Uint8Array(960);
  assert.deepEqual([...normalizePcm16(silence)], [...silence]);
}

// 6) Segments génériques/inventés rejetés, vraie parole conservée
{
  assert.ok(isGenericDubText("[Musique]"));
  assert.ok(isGenericDubText("(applaudissements)"));
  assert.ok(isGenericDubText("Dans cette partie, il explique les points importants."));
  assert.ok(isGenericDubText("En esta parte, el presentador explica el tema."));
  assert.ok(isGenericDubText("Continuons la vidéo avec la suite."));
  assert.ok(!isGenericDubText("Je gagne ma vie en vendant des produits sur internet."));
  assert.ok(!isGenericDubText("Non, je ne suis pas d'accord avec toi."));
  const kept = filterGenericSegments([
    { text: "[Musique]" },
    { text: "Bienvenue, aujourd'hui on parle d'argent." },
  ]);
  assert.equal(kept.length, 1);
}
console.log("verify-voice: OK (anti-répétition, frontière de tranche, normalisation douce, rejet générique/no-speech)");
