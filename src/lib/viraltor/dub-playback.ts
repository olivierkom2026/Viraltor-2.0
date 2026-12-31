/**
 * Gardes de lecture du doublage (test live du 26/12/2026 : répétitions
 * nettes entendues sur une vidéo courte mono-intervenant malgré
 * l'anti-répétition du script).
 *
 * Causes réelles identifiées dans le code :
 * 1. Le script peut renvoyer des segments qui se CHEVAUCHENT dans le temps
 *    (même passage décrit deux fois avec des timecodes légèrement
 *    différents). La boucle de lecture jouait le premier, puis le doublon
 *    chevauchant — d'où des phrases redites deux fois.
 * 2. L'audio était mis en cache par INDEX de segment ; quand une nouvelle
 *    tranche arrivait et que la liste était re-triée, les index bougeaient
 *    et un segment pouvait récupérer l'audio d'un autre — phrases dans le
 *    désordre.
 * 3. Rien n'empêchait de rejouer un segment déjà lu si le temps du lecteur
 *    reculait légèrement (buffering, seek) hors recul manuel franc.
 *
 * Gardes, sans toucher aux timings/synchronisation validés :
 * - normalisation : tri strict par timecode, suppression des doublons
 *   chevauchants/adjacents quasi identiques, aucun chevauchement restant
 *   (fin bornée au début du suivant) ;
 * - identité stable de segment (timecode + intervenant + texte) pour le
 *   cache audio et l'ensemble des segments déjà lus, indépendante des index ;
 * - curseur monotone : on ne joue jamais un segment commençant avant le
 *   dernier segment joué, sauf recul manuel explicite (seek).
 * Logique pure, vérifiée par scripts/verify-dub-playback.mjs.
 */
import {
  dedupeRepeatedPhrases,
  filterGenericSegments,
  isNearDuplicateText,
  isReformulatedDuplicate,
  isRepeatedSpokenText,
  sentenceFingerprints,
  textFingerprint,
  type SpokenEntry,
} from "./voice-text";

/**
 * Version du cache de doublage (segments + audio, en mémoire dans la
 * modale). v2 (28/12/2026) : invalide les entrées d'avant la
 * déduplication phrase par phrase. v3 (29/12/2026, retest Kevin HEAD
 * afac979) : invalide les segments anciens contenant des variantes
 * reformulées du même passage (répétitions 2-4x des 2 premières
 * minutes malgré le remplacement de fenêtre : la tranche couverte
 * n'était plus régénérée, l'ancien cache survivait) et la clé porte
 * désormais le videoId (un cache de langue seul pouvait servir les
 * segments d'une autre vidéo si la modale était réutilisée).
 * L'historique et la bibliothèque (localStorage, autres clés) ne sont
 * pas touchés.
 */
export const DUB_CACHE_VERSION = 3;

/** Clé du cache de segments d'une vidéo+langue (versionnée). */
export function dubSegmentsCacheKey(videoId: string, lang: string): string {
  return `v${DUB_CACHE_VERSION}:${videoId}:${lang}`;
}

/** Langue portée par une clé de cache de segments, ou null si ancienne version. */
export function dubLangFromCacheKey(key: string): string | null {
  const prefix = `v${DUB_CACHE_VERSION}:`;
  if (!key.startsWith(prefix)) return null;
  const rest = key.slice(prefix.length);
  const sep = rest.lastIndexOf(":");
  return sep > 0 ? rest.slice(sep + 1) : null;
}

/** Clé du cache audio d'un segment (versionnée). */
export function dubAudioCacheKey(
  videoId: string,
  lang: string,
  segKey: string,
  voiceVariant: string | number
): string {
  return `v${DUB_CACHE_VERSION}:${videoId}:${lang}:${segKey}:${voiceVariant}`;
}

export type PlaybackSegment = {
  startSec: number;
  endSec: number;
  text: string;
  speakerId?: string;
};

/** Identité stable d'un segment, indépendante de sa position dans la liste. */
export function segmentKey(seg: PlaybackSegment): string {
  const text = seg.text.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 80);
  return `${seg.startSec.toFixed(2)}|${seg.speakerId ?? "S1"}|${text}`;
}

/**
 * Identité de LECTURE (anti-rejeu) : timecode arrondi + intervenant,
 * SANS le texte. Cause racine des répétitions ×4-5 (retest 28/12) :
 * segmentKey inclut le texte ; quand une tranche arrivait et que la
 * liste était renormalisée (texte/startSec légèrement modifiés), la clé
 * changeait, l'ensemble des segments déjà lus ne reconnaissait plus le
 * segment, et il était rejoué. La clé de lecture ne dépend que du
 * moment et de la voix : un passage ne peut être lu qu'une fois.
 */
export function playedSegmentKey(seg: PlaybackSegment): string {
  const bucket = Math.round(seg.startSec * 2) / 2;
  return `${bucket.toFixed(1)}|${seg.speakerId ?? "S1"}`;
}

/**
 * Normalise une liste de segments pour la lecture : tri par timecode,
 * suppression des doublons (chevauchement temporel important OU texte
 * quasi identique adjacent), fins bornées pour ne jamais chevaucher.
 * Un refrain repris plus tard (pas de chevauchement, écart franc) est
 * conservé.
 */
export function normalizeSegmentsForPlayback<T extends PlaybackSegment>(
  segments: T[]
): T[] {
  const sorted = [...segments]
    .filter((s) => s && s.text?.trim() && s.endSec > s.startSec)
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const out: T[] = [];
  for (const seg of sorted) {
    const prev = out[out.length - 1];
    if (prev) {
      const overlap = Math.min(prev.endSec, seg.endSec) - seg.startSec;
      const shorter = Math.min(prev.endSec - prev.startSec, seg.endSec - seg.startSec);
      const sameSpeaker = (seg.speakerId ?? "") === (prev.speakerId ?? "");
      // Même passage décrit deux fois : chevauchement > 40 % du plus court,
      // même intervenant ou texte quasi identique. Deux intervenants
      // différents qui se chevauchent vraiment sont conservés (fin bornée).
      if (
        overlap > 0 &&
        shorter > 0 &&
        overlap / shorter > 0.25 &&
        (sameSpeaker || isReformulatedDuplicate(prev.text, seg.text, 0.5))
      ) {
        // On garde le segment le plus long (le plus complet), à timecode égal.
        if (seg.endSec - seg.startSec > prev.endSec - prev.startSec) {
          out[out.length - 1] = { ...seg, startSec: prev.startSec };
        }
        continue;
      }
      // Texte quasi identique répété peu après (même intervenant) :
      // doublon de génération, pas un refrain (retest 28/12 : même
      // phrase dite deux fois, segments qui se chevauchent).
      if (
        seg.startSec - prev.endSec < 20 &&
        ((sameSpeaker && isNearDuplicateText(prev.text, seg.text)) ||
          isReformulatedDuplicate(prev.text, seg.text))
      ) {
        continue;
      }
      // Même texte quasi identique qu'un segment récent (fenêtre 30 s,
      // pas seulement les 3 précédents : le script peut intercaler des
      // variantes), même intervenant mal attribué : une seule occurrence.
      const recentDup = out.some(
        (r) =>
          seg.startSec - r.endSec < 30 &&
          seg.startSec - r.startSec < 45 &&
          seg.startSec >= r.startSec &&
          isReformulatedDuplicate(r.text, seg.text)
      );
      if (recentDup) continue;
      // Même moment + même voix qu'un segment déjà gardé (doublon de
      // tranche avec texte reformulé) : un seul passage lu.
      const sameSlot = out.some(
        (r) =>
          Math.abs(r.startSec - seg.startSec) < 2.5 &&
          ((r.speakerId ?? "") === (seg.speakerId ?? "") ||
            isReformulatedDuplicate(r.text, seg.text, 0.5))
      );
      if (sameSlot) continue;
      // Chevauchement léger entre intervenants différents : on borne la fin
      // du précédent au début du suivant, ordre strict garanti.
      if (seg.startSec < prev.endSec) {
        prev.endSec = Math.max(prev.startSec + 0.5, seg.startSec);
      }
    }
    out.push({ ...seg });
  }
  return out;
}

/**
 * Nettoyage d'un script relu depuis le cache (ou fusionné) avant lecture :
 * phrases répétées dans la réplique retirées, segments génériques écartés,
 * normalisation anti-chevauchement, puis déduplication phrase par phrase
 * sur une fenêtre de 30 s — un segment dont au moins la moitié des mots
 * répète une phrase déjà gardée peu avant est supprimé. L'appelant
 * réécrit le cache avec le résultat : le nettoyage est définitif, pas
 * refait à chaque lecture. Aucun appel API.
 */
export function cleanCachedDubSegments<T extends PlaybackSegment>(
  segments: T[]
): T[] {
  const cleaned = normalizeSegmentsForPlayback(
    filterGenericSegments(
      segments.map((seg) => ({ ...seg, text: dedupeRepeatedPhrases(seg.text) }))
    )
  );
  const kept: T[] = [];
  const spoken: SpokenEntry[] = [];
  for (const seg of cleaned) {
    if (isRepeatedSpokenText(seg.text, spoken, seg.startSec)) continue;
    kept.push(seg);
    spoken.push({
      fp: textFingerprint(seg.text),
      sentences: sentenceFingerprints(seg.text),
      startSec: seg.startSec,
    });
  }
  return kept;
}

/**
 * Garde de lecture : un segment ne peut être joué que s'il n'a jamais été
 * joué ET s'il ne commence pas avant le dernier segment joué (curseur
 * monotone). `allowBeforeSec` sert au recul manuel explicite : après un
 * seek arrière, les segments à partir de cette position redeviennent
 * jouables (l'appelant purge alors l'ensemble des joués en conséquence).
 */
export function canPlaySegment(
  seg: PlaybackSegment,
  playedKeys: ReadonlySet<string>,
  lastPlayedStartSec: number,
  lastPlayedEndSec: number = Number.NEGATIVE_INFINITY
): boolean {
  if (playedKeys.has(playedSegmentKey(seg))) return false;
  if (playedKeys.has(segmentKey(seg))) return false;
  if (seg.startSec < lastPlayedStartSec - 0.01) return false;
  // Curseur monotone en INTERVALLE, pas seulement en début : une
  // renormalisation peut décaler le début d'un passage déjà prononcé
  // (nouvelle clé) ou réattribuer l'intervenant ; tout segment qui
  // commence dans l'intervalle déjà lu est le même passage, jamais
  // rejoué (répétitions x2-4, retest Kevin 29/12). Le segment suivant
  // légitime commence à la fin bornée du précédent : il passe.
  if (seg.startSec < lastPlayedEndSec - 0.25) return false;
  return true;
}

/**
 * Tampon d'avance qualité avant démarrage (principe Olivier 29/12 :
 * qualité > flexibilité). La vidéo ne démarre que lorsque l'audio
 * doublé couvre ce tampon devant la position de lancement ; la
 * génération continue ensuite devant la lecture, et si l'avance se
 * perd, pause de chargement annoncée plutôt que l'original seul.
 * Tampon selon difficulté : durée totale et nombre d'intervenants.
 */
export type DubDifficultyInput = {
  totalSec: number;
  speakers: { gender?: string; ageGroup?: string; tone?: string; pace?: string }[];
  segments: PlaybackSegment[];
};

/**
 * Difficulté réelle analysée (Olivier 31/12) : durée, nombre
 * d'intervenants, diversité sexe/maturité (enfant/senior), tons/rythmes
 * distincts, densité de répliques et longueur moyenne. Elle pilote le
 * tampon d'avance et le travail de préparation : une vidéo de 9 min à
 * un intervenant ne prépare pas comme 50 min multi-intervenants.
 * Score 0..1, tampon 20..60 s.
 */
export function dubDifficulty(input: DubDifficultyInput): {
  score: number;
  bufferTargetSec: number;
  workUnits: number;
} {
  const speakers = input.speakers.length ? input.speakers : [{}];
  const genders = new Set(speakers.map((s) => s.gender).filter(Boolean)).size;
  const ages = new Set(speakers.map((s) => s.ageGroup).filter(Boolean)).size;
  const tones = new Set(speakers.map((s) => s.tone).filter(Boolean)).size;
  const paces = new Set(speakers.map((s) => s.pace).filter(Boolean)).size;
  const hardAge = speakers.some(
    (s) => s.ageGroup === "child" || s.ageGroup === "senior"
  );
  const covered = input.segments.reduce(
    (mx, s) => Math.max(mx, s.endSec),
    0
  );
  const density =
    covered > 30 ? input.segments.length / (covered / 60) : 0; // répliques/min
  let score = 0;
  score += Math.min(0.25, Math.max(0, (input.totalSec - 300) / 2400) * 0.25);
  score += Math.min(0.3, Math.max(0, speakers.length - 1) * 0.08);
  if (genders > 1) score += 0.08;
  score += Math.min(0.12, Math.max(0, ages - 1) * 0.06);
  if (hardAge) score += 0.08;
  score += Math.min(0.08, Math.max(0, tones - 1) * 0.03);
  score += Math.min(0.05, Math.max(0, paces - 1) * 0.03);
  if (density > 8) score += 0.08;
  if (density > 14) score += 0.06;
  score = Math.min(1, Math.max(0, score));
  return {
    score,
    bufferTargetSec: Math.round(20 + score * 40),
    // Unités de travail de préparation : segments pondérés par difficulté.
    workUnits: Math.max(
      1,
      Math.round(Math.max(1, input.segments.length) * (1 + score))
    ),
  };
}

export function dubBufferTargetSec(
  totalSec: number,
  speakerCount: number,
  difficulty?: DubDifficultyInput
): number {
  if (difficulty) return dubDifficulty(difficulty).bufferTargetSec;
  let target = 20;
  if (totalSec > 300) target += 5;
  if (totalSec > 900) target += 5;
  if (speakerCount > 1) target += 5;
  if (speakerCount > 3) target += 5;
  return Math.min(40, target);
}

/**
 * Vitesse voix pour tenir la fenêtre du segment sans dénaturer :
 * bornée 0,92..1,25 (l'ancien plafond 1,12 laissait tout audio plus
 * long déborder sur la réplique suivante, coupé net = décalage et
 * séquence mal faite, Kevin 31/12 dès 2:41). Au-delà, ce n'est plus
 * la vitesse qui absorbe : la vidéo se met en pause de recalage le
 * temps que la voix finisse (voiceOverrunSec), jamais de coupure.
 */
export function dubVoiceRate(durationSec: number, windowSec: number): number {
  const window = Math.max(1.5, windowSec);
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 1;
  return Math.min(1.25, Math.max(0.92, durationSec / window));
}

/** Secondes de voix restant après la fin de fenêtre, à la vitesse appliquée. */
export function voiceOverrunSec(
  durationSec: number,
  windowSec: number,
  rate: number
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || rate <= 0) return 0;
  return Math.max(0, durationSec / rate - Math.max(1.5, windowSec));
}

/**
 * Compteurs cohérents : prêts recalculés, jamais > total connu,
 * total estimé >= connus. L'ancien compteur incrémental divergeait
 * quand les tranches remplaçaient les segments (prêts > total,
 * totaux qui sautent) — compteurs incohérents vus au suivi Kevin.
 */
export function coherentDubCounters(args: {
  readyRecount: number;
  knownTotal: number;
  estimatedTotal: number;
  scriptDone: boolean;
}): { ready: number; total: number } {
  const known = Math.max(0, Math.floor(args.knownTotal));
  const total = args.scriptDone
    ? known
    : Math.max(known, Math.floor(args.estimatedTotal));
  const ready = Math.min(total, Math.max(0, Math.floor(args.readyRecount)));
  return { ready, total };
}

/**
 * Progression = travail réel (Olivier 31/12) : script couvert et
 * audio du tampon prêt, pondérés, jamais un remplissage temporel.
 * Début manquant : plafond 50. Avant activation : plafond 90.
 */
export function dubWorkProgressPct(args: {
  startHoleSec: number;
  contiguousReadySpanSec: number;
  bufferTargetSec: number;
  scriptCoveredRatio: number;
  audioReadyRatio: number;
}): number {
  const spanRatio =
    args.bufferTargetSec > 0
      ? Math.min(1, Math.max(0, args.contiguousReadySpanSec / args.bufferTargetSec))
      : 0;
  const work =
    0.35 * Math.min(1, Math.max(0, args.scriptCoveredRatio)) +
    0.45 * spanRatio +
    0.2 * Math.min(1, Math.max(0, args.audioReadyRatio));
  if (args.startHoleSec > 0) return Math.min(50, Math.round(work * 50));
  return Math.min(90, Math.round(work * 90));
}

/**
 * Fusion d'une tranche fraîche : REMPLACEMENT autoritaire de la fenêtre,
 * jamais union. Cause des répétitions concentrées au début (Kevin 29/12,
 * propre après ~2:18) : une tranche régénérée (cache partiel, reprise)
 * était fusionnée en union avec les anciens segments de la même fenêtre ;
 * les variantes reformulées/décalées survivaient au nettoyage et le même
 * passage était lu 2-4 fois, surtout dans la première tranche. La tranche
 * fraîche fait foi pour [windowStart, windowEnd) ; hors fenêtre, rien ne
 * bouge. Tranche fraîche vide : on garde l'existant (échec/noSpeech ne
 * doit pas effacer un script déjà lu).
 */
export function replaceChunkSegments<T extends PlaybackSegment>(
  existing: T[],
  fresh: T[],
  windowStart: number,
  windowEnd: number
): T[] {
  if (fresh.length === 0) return existing;
  const kept = existing.filter(
    (seg) => seg.endSec <= windowStart || seg.startSec >= windowEnd
  );
  return cleanCachedDubSegments([...kept, ...fresh]);
}

/**
 * Priorité de génération TTS : les segments proches de la position de
 * lecture d'abord (ceux qu'on va entendre tout de suite), puis le reste
 * dans l'ordre. Améliore le démarrage et les reprises sans augmenter le
 * parallélisme au-delà du borné existant.
 */
export function prioritizeSegmentIndexes<T extends PlaybackSegment>(
  segments: T[],
  fromSec: number
): number[] {
  const upcoming: number[] = [];
  const past: number[] = [];
  segments.forEach((seg, i) => {
    if (seg.endSec > fromSec) upcoming.push(i);
    else past.push(i);
  });
  return [...upcoming, ...past];
}

/** Tri chronologique strict (startSec, puis endSec) — copie, jamais en place. */
export function sortSegmentsChronologically<T extends PlaybackSegment>(
  segments: T[]
): T[] {
  return [...segments].sort(
    (a, b) => a.startSec - b.startSec || a.endSec - b.endSec
  );
}

/**
 * Prochain segment à prononcer, en file STRICTEMENT chronologique :
 * le plus tôt (startSec) jamais joué et ne commençant pas dans
 * l'intervalle déjà prononcé, quel que soit l'ordre du tableau reçu.
 * Cause hors-ordre (Kevin 29/12) : la boucle cherchait « un segment
 * actif à curTime » par findIndex dans l'ordre du tableau ; une liste
 * fusionnée non triée, ou un segment tardif couvrant curTime, passait
 * avant un segment plus tôt non joué, ensuite abandonné comme
 * « dépassé » — répliques hors ordre et trous. Ici une seule file :
 * on ne prononce que le prochain, dans l'ordre, une seule fois.
 */
export function nextUnplayedSegment<T extends PlaybackSegment>(
  segments: T[],
  playedKeys: ReadonlySet<string>,
  lastPlayedEndSec: number
): T | null {
  const sorted = sortSegmentsChronologically(segments);
  for (const seg of sorted) {
    if (seg.startSec < lastPlayedEndSec - 0.25) continue;
    if (playedKeys.has(playedSegmentKey(seg))) continue;
    if (playedKeys.has(segmentKey(seg))) continue;
    return seg;
  }
  return null;
}

/**
 * Couverture audio CONTIGUË réellement prête depuis `fromSec`, en
 * secondes de temps vidéo. Cause départ 50 s sans voix (Kevin 29/12,
 * HEAD 1d3404a) : le tampon mesurait `endSec - startPos` du segment
 * prêt le plus loin ; un premier segment commençant à 50 s « couvrait »
 * donc 75 s de tampon alors que 0-50 s n'avait ni script ni voix —
 * activation immédiate, intro anglaise seule, puis retard. Ici :
 * - si le premier segment commence loin après fromSec et que le script
 *   ne couvre pas ce trou (coveredUntilSec < son début), couverture = 0 ;
 * - la chaîne s'arrête au premier segment non réglé, et à tout trou
 *   entre segments que le script ne couvre pas ;
 * - un segment en échec TTS réglé ne casse pas la chaîne (il sera
 *   sauté) mais n'ajoute pas de couverture audio.
 */
export function contiguousReadySpanSec<T extends PlaybackSegment>(
  segments: T[],
  fromSec: number,
  isReady: (seg: T) => boolean,
  isSettled: (seg: T) => boolean,
  coveredUntilSec: number
): number {
  const sorted = sortSegmentsChronologically(segments).filter(
    (seg) => seg.endSec > fromSec
  );
  if (sorted.length === 0) return 0;
  const first = sorted[0];
  // Trou initial franc (>10 s) : jamais compté comme tampon, même si
  // un cache marqué complet prétend le couvrir. Retest Kevin edb7ddb :
  // segment périmé ultérieur prêt, activation immédiate, anglais seul
  // 0:25-2:00. Un vrai silence long activera via allRemainingSettled.
  if (first.startSec > fromSec + 10) return 0;
  if (first.startSec > fromSec + 2 && coveredUntilSec < first.startSec - 1) {
    return 0;
  }
  let spanEnd = fromSec;
  let prevEnd = Math.max(fromSec, Math.min(first.startSec, coveredUntilSec));
  for (const seg of sorted) {
    // Trou franc (>10 s) dans la fenêtre de démarrage : la chaîne casse
    // TOUJOURS, même si coveredUntilSec prétend le couvrir. Retest Kevin
    // cd2cfb1 : premier segment court, trou de 75 s, segment suivant
    // prêt — le span « sautait » le trou via la couverture de tranche
    // déclarée depuis son début, le tampon paraissait plein, la vidéo
    // activait et l'anglais seul jouait le trou, voix FR en retard.
    if (seg.startSec > prevEnd + 10) break;
    if (seg.startSec > prevEnd + 3 && coveredUntilSec < seg.startSec - 1) {
      break;
    }
    if (!isSettled(seg)) break;
    if (isReady(seg)) spanEnd = Math.max(spanEnd, seg.endSec);
    prevEnd = Math.max(prevEnd, seg.endSec);
  }
  return Math.max(0, spanEnd - Math.max(fromSec, first.startSec));
}

/**
 * Trou de couverture au DÉBUT de la fenêtre de démarrage, en secondes
 * (0 = début couvert). Retest Kevin cd2cfb1 : tranche 0 sans segments
 * du début (premier segment utile après un trou de 75 s), tampon
 * activé malgré le trou, anglais seul au début, voix FR seulement
 * ~3:26 d'écoute avec retard. Deux formes du même défaut :
 * - premier segment commençant >10 s après la position de lancement ;
 * - premier segment court puis trou >10 s avant d'avoir couvert le
 *   tampon d'avance (la couverture de tranche déclarée depuis son
 *   début masquait le trou).
 * Un trou >0 interdit l'activation : pause tampon, régénération
 * ciblée de la tranche de départ, puis message honnête si le trou
 * persiste — jamais l'original seul qui traverse le trou.
 */
export function startCoverageHoleSec<T extends PlaybackSegment>(
  segments: T[],
  fromSec: number,
  bufferTargetSec: number
): number {
  const sorted = sortSegmentsChronologically(segments).filter(
    (seg) => seg.endSec > fromSec
  );
  if (sorted.length === 0) return Number.POSITIVE_INFINITY;
  const first = sorted[0];
  if (first.startSec > fromSec + 10) return first.startSec - fromSec;
  let prevEnd = Math.max(fromSec, first.endSec);
  for (let i = 1; i < sorted.length; i++) {
    if (prevEnd - fromSec >= bufferTargetSec) return 0;
    const seg = sorted[i];
    if (seg.startSec > prevEnd + 10) return seg.startSec - prevEnd;
    prevEnd = Math.max(prevEnd, seg.endSec);
  }
  return 0;
}

/**
 * Progression de préparation HONNÊTE avant démarrage (retest Kevin
 * HEAD 18e4f86 : 90 % figé, début non analysé, voix jamais démarrée).
 * Cause : le pourcentage comptait les segments TTS prêts d'un tampon
 * composé de segments ULTÉRIEURS ; tous prêts = 90 % alors que le
 * début manquait et que l'activation était interdite. Règle : tant
 * que le début n'est pas couvert, plafond 50 % ; ensuite le
 * pourcentage suit le span audio contigu réellement prêt rapporté
 * au tampon cible, plafonné à 90 % avant activation.
 */
export function dubPrepProgressPct(args: {
  startHoleSec: number;
  contiguousReadySpanSec: number;
  bufferTargetSec: number;
  scriptCoveredRatio: number;
}): number {
  const spanRatio =
    args.bufferTargetSec > 0
      ? Math.min(1, Math.max(0, args.contiguousReadySpanSec / args.bufferTargetSec))
      : 0;
  if (args.startHoleSec > 0) {
    // Début manquant : la couverture du reste ne vaut pas 90 %.
    return Math.min(50, Math.round(Math.max(spanRatio, Math.min(1, args.scriptCoveredRatio)) * 50));
  }
  return Math.min(90, Math.round(spanRatio * 90));
}
