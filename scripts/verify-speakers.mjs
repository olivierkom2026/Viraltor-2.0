/**
 * Vérification de la logique de diarisation (registre des intervenants)
 * sans clés API : mono-intervenant, dialogue femme/homme, multi-âges,
 * réapparition après plusieurs tranches, registre borné, variantes de voix.
 * Usage : node scripts/verify-speakers.mjs
 */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(join(root, "src/lib/viraltor/speakers.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const tmp = join(mkdtempSync(join(tmpdir(), "viraltor-speakers-")), "speakers.mjs");
writeFileSync(tmp, outputText);
const {
  MAX_SPEAKERS,
  normalizeSpeakers,
  normalizeSpeakerId,
  resolveSegmentSpeaker,
  voiceVariantFor,
  lockSegmentsToRegistry,
  extendRegistryWithSegments,
  mergeSpeakers,
} = await import(tmp);

const fallback = { gender: "male", ageGroup: "adult", tone: "warm", pace: "normal" };

// 1. Mono-intervenant : tout reste S1, variante 0
{
  const reg = [];
  for (let i = 0; i < 5; i++) {
    const sp = resolveSegmentSpeaker({ speakerId: "S1", gender: "male", ageGroup: "adult" }, reg, fallback);
    assert.equal(sp.id, "S1");
  }
  assert.equal(reg.length, 1);
  assert.equal(voiceVariantFor(reg[0], reg), 0);
}

// 2. Dialogue femme/homme : deux ids, sexes respectés, réapparition stable
{
  const reg = [];
  const seq = [
    { speakerId: "S1", gender: "male", ageGroup: "adult" },
    { speakerId: "S2", gender: "female", ageGroup: "adult" },
    { speakerId: "S1", gender: "male", ageGroup: "adult" },
    { speakerId: "S2", gender: "female", ageGroup: "adult" },
  ];
  const ids = seq.map((h) => resolveSegmentSpeaker(h, reg, fallback).id);
  assert.deepEqual(ids, ["S1", "S2", "S1", "S2"]);
  assert.equal(reg[1].gender, "female");
}

// 3. Multi-âges sans id explicite : enfant puis adulte puis senior = 3 voix
{
  const reg = [];
  const a = resolveSegmentSpeaker({ gender: "female", ageGroup: "child" }, reg, fallback);
  const b = resolveSegmentSpeaker({ gender: "female", ageGroup: "adult" }, reg, fallback);
  const c = resolveSegmentSpeaker({ gender: "male", ageGroup: "senior" }, reg, fallback);
  assert.equal(new Set([a.id, b.id, c.id]).size, 3);
  // La fillette réapparaît 10 minutes plus tard : même id retrouvé par sexe+âge
  const again = resolveSegmentSpeaker({ gender: "female", ageGroup: "child" }, reg, fallback);
  assert.equal(again.id, a.id);
}

// 4. Deux hommes adultes : ids distincts, variantes de voix 0 puis 1
{
  const reg = [];
  const h1 = resolveSegmentSpeaker({ speakerId: "S1", gender: "male", ageGroup: "adult" }, reg, fallback);
  const h2 = resolveSegmentSpeaker({ speakerId: "S2", gender: "male", ageGroup: "adult" }, reg, fallback);
  const f1 = resolveSegmentSpeaker({ speakerId: "S3", gender: "female", ageGroup: "adult" }, reg, fallback);
  assert.equal(voiceVariantFor(h1, reg), 0);
  assert.equal(voiceVariantFor(h2, reg), 1);
  assert.equal(voiceVariantFor(f1, reg), 0);
}

// 5. Vidéo très longue / foule : registre borné, repli sur la voix la plus proche
{
  const reg = [];
  for (let i = 1; i <= MAX_SPEAKERS + 4; i++) {
    resolveSegmentSpeaker(
      { speakerId: `S${i}`, gender: i % 2 ? "male" : "female", ageGroup: "adult" },
      reg,
      fallback
    );
  }
  assert.equal(reg.length, MAX_SPEAKERS);
  const extra = resolveSegmentSpeaker({ speakerId: "S99", gender: "female", ageGroup: "adult" }, reg, fallback);
  assert.equal(extra.gender, "female");
}

// 6. Normalisation robuste des réponses modèle/client
{
  assert.equal(normalizeSpeakerId("speaker 3"), "S3");
  assert.equal(normalizeSpeakerId(2), "S2");
  assert.equal(normalizeSpeakerId("narrateur"), null);
  const reg = normalizeSpeakers([
    { id: "S1", gender: "female", ageGroup: "young_adult", tone: "bright", pace: "energetic" },
    { id: "S1", gender: "male", ageGroup: "adult" },
    "garbage",
    { id: "S2", gender: "???", ageGroup: "???" },
  ]);
  assert.equal(reg.length, 2);
  assert.equal(reg[0].gender, "female");
  assert.equal(reg[1].ageGroup, "adult");
}

// 7. Registre partagé entre langues : même nombre de voix FR -> ES
{
  const registryFr = normalizeSpeakers([
    { id: "S1", gender: "female", ageGroup: "adult" },
    { id: "S2", gender: "male", ageGroup: "adult" },
    { id: "S3", gender: "male", ageGroup: "senior" },
  ]);
  const segmentsEs = [
    { speakerId: "S1", gender: "female", ageGroup: "adult" },
    { speakerId: "S7", gender: "male", ageGroup: "adult" },
    { speakerId: "S8", gender: "male", ageGroup: "senior" },
    { speakerId: undefined, gender: "female", ageGroup: "adult" },
  ];
  const locked = lockSegmentsToRegistry(segmentsEs, registryFr);
  assert.deepEqual(locked.map((x) => x.speakerId), ["S1", "S2", "S3", "S1"]);
  assert.equal(new Set(locked.map((x) => x.speakerId)).size, 3);
}

// 8. Registre extensible : identité stable + nouveaux intervenants ajoutés
{
  const registry = normalizeSpeakers([
    { id: "S1", gender: "male", ageGroup: "adult" },
    { id: "S2", gender: "female", ageGroup: "young_adult" },
  ]);
  const { segments, registry: extended } = extendRegistryWithSegments(
    [
      { speakerId: "S1", gender: "male", ageGroup: "adult" },
      { speakerId: "S3", gender: "male", ageGroup: "young_adult" },
      { speakerId: "S4", gender: "female", ageGroup: "adult" },
      { speakerId: "S3", gender: "male", ageGroup: "young_adult" },
    ],
    registry
  );
  assert.equal(extended.length, 4);
  assert.deepEqual(segments.map((x) => x.speakerId), ["S1", "S3", "S4", "S3"]);
  const merged = mergeSpeakers(extended, normalizeSpeakers([{ id: "S5", gender: "male", ageGroup: "senior" }]));
  assert.equal(merged.length, 5);
  assert.equal(MAX_SPEAKERS, 12);
}
console.log("verify-speakers: OK (mono, dialogue F/H, multi-âges, variantes, registre borné, partagé et extensible entre langues)");
