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
const { canonicalizeTimeline, dubDifficulty, pipelineProgressPct, durationBudget, measuredPlacement, captionAt, speechCoverageHoles, isSpeechCoverageComplete, realDurationSec, activationStartSec, splitSpeechHoleWindows, startFailFast, scriptWindowTimeoutMs, dubErrorStateCoherent, geminiVideoClip, headWindowTerminal, synchronizedStartReady, shouldRestartSynchronizedStart, synchronizedAudioStartSec, playbackProgressPct, resumePositionSec, dubSampleRate, segmentGain, fadeDurationSec, softLimitSample, applySoftLimiter, driftCorrection } =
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
  assert.equal(tl.complete, true); // début 0, queue 2 s seulement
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

// Couverture parole complète : queue de 20 s / trou interne = incomplet
{
  assert.equal(isSpeechCoverageComplete([seg(0, 10, "a"), seg(10, 20, "b")], 40), false);
  assert.equal(speechCoverageHoles([seg(0, 10, "a"), seg(30, 40, "b")], 40)[0].kind, "gap");
  assert.equal(speechCoverageHoles([seg(8, 18, "a")], 18)[0].kind, "head");
  assert.equal(isSpeechCoverageComplete([seg(0, 9, "a"), seg(9, 18, "b")], 18), true);
  // Silence confirmé par réanalyse ciblée : trou accepté, pas inventé
  assert.equal(
    isSpeechCoverageComplete([seg(0, 10, "a"), seg(30, 40, "b")], 40, [{ start: 10, end: 30 }]),
    true
  );
  assert.equal(isSpeechCoverageComplete([], 18), false);
}
// Durée réelle Short + activation au début de parole
{
  assert.equal(realDurationSec(18, 0), 18);
  assert.equal(realDurationSec(0, 53), 53);
  assert.equal(activationStartSec(1.2, undefined), 0);
  assert.equal(activationStartSec(1.2, 2), 0);
  assert.equal(activationStartSec(1.2, 90), 90);
}
// 100 % préparation seulement couverture + voix + assemblage prouvés
{
  assert.ok(pipelineProgressPct({ scriptRatio: 0.8, voiceRatio: 1, assemblyDone: true }) < 100);
  assert.ok(pipelineProgressPct({ scriptRatio: 1, voiceRatio: 0.9, assemblyDone: true }) < 100);
}
// Début figé (Kevin 31/12) : tête 30 s max, échec rapide, état cohérent
{
  assert.deepEqual(
    splitSpeechHoleWindows({ start: 0, end: 61, kind: "head" }).map((w) => [w.start, w.end]),
    [[0, 30], [30, 60], [60, 61]]
  );
  assert.deepEqual(
    splitSpeechHoleWindows({ start: 10, end: 130, kind: "gap" }).map((w) => [w.start, w.end]),
    [[10, 70], [70, 130]]
  );
  assert.equal(startFailFast({ focusWindowTried: true, focusWindowStillFailed: true, failureReason: "network" }), true);
  assert.equal(startFailFast({ focusWindowTried: true, focusWindowStillFailed: true, failureReason: null }), true);
  assert.equal(startFailFast({ focusWindowTried: true, focusWindowStillFailed: true, failureReason: "rate_limit_minute" }), false);
  assert.equal(startFailFast({ focusWindowTried: true, focusWindowStillFailed: false, failureReason: "network" }), false);
  assert.ok(scriptWindowTimeoutMs(true) <= 55000);
  assert.deepEqual(dubErrorStateCoherent({ hasError: true, loading: false }), { showRetry: true, showPreparing: false });
  assert.deepEqual(dubErrorStateCoherent({ hasError: false, loading: true }), { showRetry: false, showPreparing: true });
}
// Clipping Gemini par fenêtre + échec tête terminal immédiat
{
  assert.deepEqual(geminiVideoClip(0, 30), { startOffset: "0s", endOffset: "30s" });
  assert.deepEqual(geminiVideoClip(120.4, 239.6), { startOffset: "120s", endOffset: "240s" });
  assert.equal(headWindowTerminal({ isHeadWindow: true, headHoleSec: 75, windowFailed: false, failureReason: null }), true);
  assert.equal(headWindowTerminal({ isHeadWindow: true, headHoleSec: 0, windowFailed: true, failureReason: "network" }), true);
  assert.equal(headWindowTerminal({ isHeadWindow: true, headHoleSec: 75, windowFailed: true, failureReason: "rate_limit_minute" }), false);
  assert.equal(headWindowTerminal({ isHeadWindow: false, headHoleSec: 75, windowFailed: true, failureReason: "network" }), false);
  assert.equal(headWindowTerminal({ isHeadWindow: true, headHoleSec: 2, windowFailed: false, failureReason: null }), false);
}
// Replay/réactivation synchronisés + 100 % à la fin réelle
{
  const ready = { playerState: 1, playerTimeSec: 0.2, targetSec: 0, audioReadyState: 4, audioTimeSec: 0 };
  assert.equal(synchronizedStartReady(ready), true);
  // Buffering (état 3) ou pause : la piste ne démarre pas, rien n'est consommé
  assert.equal(synchronizedStartReady({ ...ready, playerState: 3 }), false);
  assert.equal(synchronizedStartReady({ ...ready, playerState: 2 }), false);
  // Lecteur encore à l'ancienne position : pas de démarrage parasite
  assert.equal(synchronizedStartReady({ ...ready, playerTimeSec: 240 }), false);
  // Piste pas prête ou pas recalée à zéro : pas de démarrage
  assert.equal(synchronizedStartReady({ ...ready, audioReadyState: 1 }), false);
  assert.equal(synchronizedStartReady({ ...ready, audioTimeSec: 5 }), false);
  // Dépassement avant démarrage : repartir de la cible, jamais sauter la phrase
  assert.equal(shouldRestartSynchronizedStart(1.4, 0), true);
  assert.equal(shouldRestartSynchronizedStart(0.5, 0), false);
  assert.equal(synchronizedAudioStartSec(0.2, 0), 0.2);
  assert.equal(synchronizedAudioStartSec(9, 0), 0.75);
  assert.equal(synchronizedAudioStartSec(-1, 0), 0);
  // Cible en cours de vidéo (bascule de langue) : même poignée
  assert.equal(synchronizedStartReady({ playerState: 1, playerTimeSec: 90.3, targetSec: 90, audioReadyState: 3, audioTimeSec: 90 }), true);
  // 100 % à l'état fin même si le timecode est retombé (99 % à 9:57)
  assert.equal(playbackProgressPct({ playerState: 0, currentTimeSec: 0, durationSec: 598 }), 100);
  assert.equal(playbackProgressPct({ playerState: 0, currentTimeSec: 597, durationSec: 598 }), 100);
  assert.equal(playbackProgressPct({ playerState: 1, currentTimeSec: 597.6, durationSec: 598 }), 100);
  assert.ok(playbackProgressPct({ playerState: 1, currentTimeSec: 590, durationSec: 598 }) < 100);
  assert.equal(playbackProgressPct({ playerState: 1, currentTimeSec: 0, durationSec: 598 }), 0);
}
// Reprise position + qualité audible (Olivier 31/12)
{
  // Désactiver à 240 s -> réactiver reprend à 240 s, pas à zéro
  assert.equal(resumePositionSec({ playerState: 1, playerTimeSec: 240, durationSec: 598 }), 240);
  assert.equal(resumePositionSec({ playerState: 2, playerTimeSec: 90.5, durationSec: 598 }), 90.5);
  // Fin de vidéo / position collée à la fin -> zéro (replay)
  assert.equal(resumePositionSec({ playerState: 0, playerTimeSec: 597, durationSec: 598 }), 0);
  assert.equal(resumePositionSec({ playerState: 1, playerTimeSec: 597.8, durationSec: 598 }), 0);
  assert.equal(resumePositionSec({ playerState: 1, playerTimeSec: 0, durationSec: 598 }), 0);
  assert.equal(resumePositionSec({ playerState: 1, playerTimeSec: Number.NaN, durationSec: 598 }), 0);
  // 24 kHz constant lecture = export, même vidéo longue
  assert.equal(dubSampleRate(60), 24000);
  assert.equal(dubSampleRate(2700), 24000);
  assert.equal(dubSampleRate(7200), 24000);
  // Normalisation : voix faible remontée bornée, voix forte baissée, silence intact
  assert.ok(segmentGain(0.025, 0.2) > 1 && segmentGain(0.025, 0.2) <= 2);
  assert.ok(segmentGain(0.4, 0.95) < 1);
  assert.equal(segmentGain(0.0005, 0.001), 1);
  assert.ok(0.9 * segmentGain(0.05, 0.9) <= 0.89 + 1e-9);
  // Fondus anti-clic bornés sur répliques courtes
  assert.equal(fadeDurationSec(5), 0.012);
  assert.equal(fadeDurationSec(0.04), 0.01);
  assert.equal(fadeDurationSec(0), 0);
  // Limiteur doux : identité sous plafond, jamais d'écrêtage au-delà
  assert.equal(softLimitSample(0.5), 0.5);
  assert.ok(softLimitSample(1.8) < 1 && softLimitSample(1.8) > 0.89);
  assert.ok(softLimitSample(-1.8) > -1);
  const limited = applySoftLimiter(new Float32Array([0.2, 2, -2]));
  assert.ok(Math.abs(limited[1]) < 1 && Math.abs(limited[2]) < 1);
  // Dérive douce : rien / micro-vitesse bornée / seek seulement grand écart
  assert.deepEqual(driftCorrection(100.05, 100), { action: "none", rate: 1 });
  const ahead = driftCorrection(100.4, 100);
  assert.equal(ahead.action, "rate"); assert.ok(ahead.rate < 1 && ahead.rate >= 0.96);
  const behind = driftCorrection(99.6, 100);
  assert.equal(behind.action, "rate"); assert.ok(behind.rate > 1 && behind.rate <= 1.04);
  assert.deepEqual(driftCorrection(102, 100), { action: "seek", rate: 1 });
  // Sous-titre aligné fin de réplique (plus +1,5 s)
  const tl2 = canonicalizeTimeline([seg(0, 5, "Un"), seg(10, 15, "Deux")], 20);
  assert.equal(captionAt(tl2.segments, 5.2)?.text, "Un");
  assert.equal(captionAt(tl2.segments, 6), null);
}
console.log("verify-dub-pipeline OK");
