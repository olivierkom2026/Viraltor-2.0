/**
 * Vérification de la détection du doublage automatique YouTube
 * (choix Olivier 28/12/2026 : original à 0 % uniquement dans ce cas).
 * Usage : node scripts/verify-yt-autodub.mjs
 */
import assert from "node:assert";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "viraltor-yt-autodub-"));
const source = readFileSync(join(root, "src/lib/viraltor/yt-autodub.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(dir, "yt-autodub.mjs"), outputText);
const { assessYtAutoDub, langCodesFromTracks, langCodeFromTrack } = await import(join(dir, "yt-autodub.mjs"));

// 1) Piste audio cible exposée : détecté, confiance haute
{
  const r = assessYtAutoDub({ targetLang: "fr", originalLang: "en", audioTrackLangs: ["en", "fr"] });
  assert.equal(r.detected, true);
  assert.equal(r.confidence, "high");
}
// 2) Sous-titres cible + titre lecteur traduit : probable
{
  const r = assessYtAutoDub({
    targetLang: "fr",
    originalLang: "en",
    captionTrackLangs: ["en", "fr"],
    playerTitle: "Vous dites vouloir devenir riche. Prouvez-le.",
    originalTitle: "You Say You Want to be Rich. Prove It.",
  });
  assert.equal(r.detected, true);
  assert.equal(r.confidence, "probable");
}
// 3) Sous-titres cible seuls : insuffisant, comportement inchangé
{
  const r = assessYtAutoDub({
    targetLang: "fr",
    originalLang: "en",
    captionTrackLangs: ["en", "fr"],
    playerTitle: "You Say You Want to be Rich. Prove It.",
    originalTitle: "You Say You Want to be Rich. Prove It.",
  });
  assert.equal(r.detected, false);
}
// 4) Aucun signal : non détecté
{
  const r = assessYtAutoDub({ targetLang: "fr", originalLang: "en" });
  assert.equal(r.detected, false);
}
// 5) Langue cible = langue originale : jamais coupé
{
  const r = assessYtAutoDub({ targetLang: "en", originalLang: "en", audioTrackLangs: ["en"] });
  assert.equal(r.detected, false);
}
// 6) Codes régionaux normalisés (fr-FR, en-US)
{
  const r = assessYtAutoDub({ targetLang: "fr-FR", originalLang: "en-US", audioTrackLangs: ["fr-FR"] });
  assert.equal(r.detected, true);
}

// 7) Sous-titres cible + piste courante cible : probable (audit 28/12)
{
  const r = assessYtAutoDub({
    targetLang: "fr",
    originalLang: "en",
    captionTrackLangs: ["en", "fr"],
    currentCaptionLang: "fr-FR",
    playerTitle: "You Say You Want to be Rich. Prove It.",
    originalTitle: "You Say You Want to be Rich. Prove It.",
  });
  assert.equal(r.detected, true);
  assert.equal(r.confidence, "probable");
  assert.equal(r.reason, "captions+current-track");
}
// 8) Piste courante cible sans piste cible dans la liste : insuffisant
{
  const r = assessYtAutoDub({
    targetLang: "fr",
    originalLang: "en",
    captionTrackLangs: ["en"],
    currentCaptionLang: "fr",
  });
  assert.equal(r.detected, false);
}
// 9) Sous-titres cible + piste courante dans une autre langue : non
{
  const r = assessYtAutoDub({
    targetLang: "fr",
    originalLang: "en",
    captionTrackLangs: ["en", "fr", "es"],
    currentCaptionLang: "es",
    playerTitle: "You Say You Want to be Rich. Prove It.",
    originalTitle: "You Say You Want to be Rich. Prove It.",
  });
  assert.equal(r.detected, false);
}

// 10) Formats de piste variables exposés par les lecteurs (retest Kevin)
{
  assert.deepEqual(langCodesFromTracks([{ languageCode: "fr-FR" }, { language: "en" }, { lang: "es" }, { id: ".fr" }, { id: "a.de" }, { id: "track1" }, null, "fr"]), ["fr", "en", "es", "fr", "de"]);
  assert.equal(langCodeFromTrack({ id: "fr-FR" }), "fr");
  assert.equal(langCodeFromTrack(null), null);
  assert.deepEqual(langCodesFromTracks(undefined), []);
}
// 11) Titre lecteur = titre traduit Viraltor + sous-titres cible : probable
{
  const r = assessYtAutoDub({ targetLang:"fr", originalLang:"en", captionTrackLangs:["en","fr"],
    playerTitle:"Vous dites vouloir devenir riche. Prouvez-le.",
    originalTitle:"You Say You Want to be Rich. Prove It.",
    translatedTitle:"Vous dites vouloir devenir riche. Prouvez-le." });
  assert.equal(r.detected, true);
}
// 12) Titre de recherche déjà en français + sous-titres cible : probable
{
  const r = assessYtAutoDub({ targetLang:"fr", originalLang:"en", captionTrackLangs:["fr"],
    playerTitle:"Vous dites vouloir devenir riche, prouvez le",
    originalTitle:"Vous dites vouloir devenir riche, prouvez le" });
  assert.equal(r.detected, true);
  assert.equal(r.reason, "captions+title-in-target-lang");
}
// 13) Cas normal évident : titre anglais, sous-titres FR seuls : non coupé
{
  const r = assessYtAutoDub({ targetLang:"fr", originalLang:"en", captionTrackLangs:["en","fr"],
    playerTitle:"How to tie your shoes", originalTitle:"How to tie your shoes",
    translatedTitle:"Comment nouer vos lacets" });
  assert.equal(r.detected, false);
}
console.log("verify-yt-autodub: OK");
