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
const { segmentKey, normalizeSegmentsForPlayback, canPlaySegment, prioritizeSegmentIndexes, cleanCachedDubSegments, dubSegmentsCacheKey, dubLangFromCacheKey, dubAudioCacheKey, dubBufferTargetSec, replaceChunkSegments, nextUnplayedSegment, contiguousReadySpanSec, startCoverageHoleSec, playedSegmentKey, dubPrepProgressPct, dubDifficulty, dubVoiceRate, voiceOverrunSec, coherentDubCounters, dubWorkProgressPct } =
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

// 8) Clés de cache versionnées v3 + videoId (ancien cache invalidé)
{
  assert.equal(dubSegmentsCacheKey("vid", "fr"), "v3:vid:fr");
  assert.equal(dubLangFromCacheKey("v3:vid:es"), "es");
  assert.equal(dubLangFromCacheKey("v2:es"), null);
  assert.equal(dubLangFromCacheKey("fr"), null);
  assert.ok(dubAudioCacheKey("vid", "fr", "k", "v").startsWith("v3:vid:fr:"));
}

// 9) Intervalle déjà lu : passage décalé/réattribué jamais rejoué
{
  assert.equal(canPlaySegment(seg(32, 40, "Même passage décalé", "S2"), new Set(), 30, 38), false);
  assert.equal(canPlaySegment(seg(38, 46, "Réplique suivante"), new Set(), 30, 38), true);
}
// 10) Tampon qualité selon difficulté
{
  assert.equal(dubBufferTargetSec(120, 1), 20);
  assert.ok(dubBufferTargetSec(598, 1) >= 25);
  assert.ok(dubBufferTargetSec(3600, 6) <= 40);
  assert.ok(dubBufferTargetSec(3600, 6) > dubBufferTargetSec(120, 1));
}
// 11) Tranche fraîche remplace la fenêtre, jamais union (répétitions début)
{
  const oldSegs=[seg(0,10,"Ancienne variante un"),seg(10,20,"Ancienne variante deux"),seg(130,140,"Hors fenêtre")];
  const fresh=[seg(0,12,"Nouvelle version du passage"),seg(12,22,"Suite nouvelle")];
  const merged=replaceChunkSegments(oldSegs,fresh,0,120);
  assert.equal(merged.length,3);
  assert.ok(!merged.some(x=>x.text.includes("Ancienne")));
  assert.ok(merged.some(x=>x.text==="Hors fenêtre"));
  assert.equal(replaceChunkSegments(oldSegs,[],0,120),oldSegs);
}
// 12) Variantes reformulées séquentielles du même passage (Kevin 29/12) :
// le serveur sérialisait les chevauchements, les reformulations passaient
// sous le seuil quasi-identique et étaient lues 2-4 fois.
{
  const out = cleanCachedDubSegments([
    seg(0, 8, "Vous n'êtes pas prêts à faire un sacrifice pour devenir riches"),
    seg(8, 16, "Vous n'êtes pas prêts à faire un sacrifice pour être riches"),
    seg(16, 24, "Vous ne voulez pas faire de sacrifice pour devenir riches"),
    seg(24, 32, "La volonté d'apprendre est la première qualité requise ici"),
    seg(120, 128, "Vous n'êtes pas prêts à faire un sacrifice pour devenir riches"),
  ]);
  assert.deepEqual(out.map((x) => x.startSec), [0, 24, 120]);
}
// 13) Même créneau, intervenant mal attribué, texte reformulé : un seul
{
  const out = normalizeSegmentsForPlayback([
    seg(0, 8, "Le secret est de rester enseignable chaque jour", "S1"),
    seg(1, 9, "Le secret c'est de rester enseignable tous les jours", "S2"),
    seg(9, 16, "Ensuite il raconte son apprentissage du kung fu", "S1"),
  ]);
  assert.equal(out.length, 2);
}
// 14) File strictement chronologique quel que soit l'ordre du tableau
{
  const segs=[seg(40,48,"Quatrième réplique"),seg(0,8,"Première réplique"),seg(20,28,"Troisième réplique"),seg(9,18,"Deuxième réplique")];
  assert.equal(nextUnplayedSegment(segs,new Set(),-Infinity).startSec,0);
  const played=new Set([playedSegmentKey(segs[1]),playedSegmentKey(segs[3])]);
  assert.equal(nextUnplayedSegment(segs,played,18).startSec,20);
  // Jamais un segment commençant dans l'intervalle déjà prononcé
  assert.equal(nextUnplayedSegment(segs,new Set(),28).startSec,40);
}
// 15) Tampon contigu : premier segment à 50 s, trou non couvert = 0
{
  const segs=[seg(50,58,"Réplique tardive"),seg(58,75,"Suite tardive")];
  assert.equal(contiguousReadySpanSec(segs,0,()=>true,()=>true,0),0);
  // Trou initial franc même "couvert" par un cache complet périmé :
  // jamais un tampon (Kevin edb7ddb, anglais seul 0:25-2:00)
  assert.equal(contiguousReadySpanSec(segs,0,()=>true,()=>true,120),0);
  // Chaîne cassée par un segment non réglé
  const chain=[seg(0,10,"Un"),seg(10,20,"Deux"),seg(20,40,"Trois")];
  assert.equal(contiguousReadySpanSec(chain,0,(x)=>x.startSec!==10,(x)=>x.startSec!==10,120),10);
  // Échec TTS réglé : chaîne continue, pas de couverture ajoutée par lui seul
  assert.equal(contiguousReadySpanSec(chain,0,(x)=>x.startSec!==10,()=>true,120),40);
}
// 16) Trou de début (Kevin cd2cfb1 : trou 75 s, anglais seul, FR ~3:26)
{
  // Tranche 0 sans segment du début : trou = distance au premier segment
  const late=[seg(75,85,"Première réplique utile"),seg(85,100,"Suite")];
  assert.equal(startCoverageHoleSec(late,0,25),75);
  assert.equal(contiguousReadySpanSec(late,0,()=>true,()=>true,Infinity),0);
  // Premier segment court puis trou de 67 s : le span ne saute plus le
  // trou même si la couverture déclarée le prétend couvert
  const gap=[seg(2,8,"Intro courte"),seg(75,90,"Reprise tardive"),seg(90,110,"Suite")];
  assert.equal(startCoverageHoleSec(gap,0,25),67);
  assert.equal(contiguousReadySpanSec(gap,0,()=>true,()=>true,Infinity),6);
  // Début couvert en continu jusqu'au tampon : aucun trou
  const ok=[seg(1,10,"Un"),seg(10,20,"Deux"),seg(21,32,"Trois"),seg(90,100,"Plus tard")];
  assert.equal(startCoverageHoleSec(ok,0,25),0);
  // Trou après le tampon déjà couvert : pas un trou de début
  assert.equal(startCoverageHoleSec(ok,0,20),0);
  // Aucun segment : trou infini, jamais d'activation
  assert.equal(startCoverageHoleSec([],0,25),Infinity);
}
console.log("verify-dub-playback: OK (doublons chevauchants, ordre strict, anti-rejeu, curseur, priorité, cache v2 nettoyé)");

// Progression honnête : début manquant = jamais 90 % figé (Kevin 18e4f86)
{
  assert.ok(dubPrepProgressPct({ startHoleSec: 75, contiguousReadySpanSec: 0, bufferTargetSec: 25, scriptCoveredRatio: 1 }) <= 50);
  assert.equal(dubPrepProgressPct({ startHoleSec: 0, contiguousReadySpanSec: 25, bufferTargetSec: 25, scriptCoveredRatio: 0.2 }), 90);
  assert.equal(dubPrepProgressPct({ startHoleSec: 0, contiguousReadySpanSec: 0, bufferTargetSec: 25, scriptCoveredRatio: 1 }), 0);
}
console.log("verify-dub-playback: progression honnête OK");

// 17) Difficulté réelle : 9 min mono < 50 min multi sexe/maturité/ton
{
  const easy=dubDifficulty({totalSec:598,speakers:[{gender:"male",ageGroup:"adult",tone:"warm",pace:"normal"}],segments:[seg(0,8,"Un"),seg(8,16,"Deux")]});
  const hard=dubDifficulty({totalSec:3000,speakers:[{gender:"male",ageGroup:"adult",tone:"deep",pace:"calm"},{gender:"female",ageGroup:"child",tone:"bright",pace:"energetic"},{gender:"female",ageGroup:"senior",tone:"soft",pace:"calm"}],segments:Array.from({length:200},(_,i)=>seg(i*4,i*4+3,"R"+i))});
  assert.ok(hard.score>easy.score && hard.bufferTargetSec>easy.bufferTargetSec);
  assert.ok(easy.bufferTargetSec>=20 && hard.bufferTargetSec<=60);
}
// 18) Durée TTS vs fenêtre : vitesse bornée, overrun explicite (pause recalage)
{
  assert.equal(dubVoiceRate(10,10),1);
  assert.equal(dubVoiceRate(20,10),1.25);
  assert.ok(voiceOverrunSec(20,10,1.25)>5);
  assert.equal(voiceOverrunSec(9,10,1),0);
}
// 19) Compteurs cohérents et progression travail réel
{
  assert.deepEqual(coherentDubCounters({readyRecount:120,knownTotal:100,estimatedTotal:90,scriptDone:true}),{ready:100,total:100});
  assert.deepEqual(coherentDubCounters({readyRecount:10,knownTotal:100,estimatedTotal:140,scriptDone:false}),{ready:10,total:140});
  assert.ok(dubWorkProgressPct({startHoleSec:10,contiguousReadySpanSec:60,bufferTargetSec:60,scriptCoveredRatio:1,audioReadyRatio:1})<=50);
  assert.equal(dubWorkProgressPct({startHoleSec:0,contiguousReadySpanSec:60,bufferTargetSec:60,scriptCoveredRatio:1,audioReadyRatio:1}),90);
  assert.ok(dubWorkProgressPct({startHoleSec:0,contiguousReadySpanSec:0,bufferTargetSec:60,scriptCoveredRatio:0,audioReadyRatio:0})===0);
}
console.log("verify-dub-playback: difficulté/vitesse/compteurs/progression travail OK");
