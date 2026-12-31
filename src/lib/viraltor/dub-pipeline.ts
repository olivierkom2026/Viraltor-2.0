/**
 * Pipeline piste complète avant lecture (feu vert Olivier 31/12/2026).
 *
 * Remplace la lecture segment par segment en direct, cause prouvée des
 * répétitions / voix coupée / retard croissant : chaque réplique créait
 * un audio, tronquait si retard, coupait si trop long, seeks de recalage
 * répétés, script fusionné pendant la lecture.
 *
 * Nouvelle voie, qualité avant vitesse, temps variable selon difficulté :
 * 1. script complet -> timeline canonique IMMUABLE validée début->fin ;
 * 2. intervenants (sexe, maturité, ton) analysés, difficulté calculée ;
 * 3. traduction à budget de durée, TTS mesuré, régénération plus courte
 *    si débordement mesuré ;
 * 4. UNE piste audio assemblée sur la timeline exacte, silences compris ;
 * 5. lecture simple synchronisée à l'horloge du lecteur, aucun seek par
 *    réplique, répétition impossible (piste figée), export = même piste.
 * Logique pure, vérifiée par scripts/verify-dub-pipeline.mjs.
 */

export type PipelineSegment = {
  startSec: number;
  endSec: number;
  text: string;
  speakerId?: string;
  gender?: string;
  ageGroup?: string;
  tone?: string;
};

export type PipelineSpeaker = {
  id: string;
  gender?: string;
  ageGroup?: string;
  tone?: string;
};

export type CanonicalTimeline<T extends PipelineSegment> = {
  segments: T[];
  /** Couverture contiguë début->fin prouvée (pas de trou franc, fin atteinte). */
  complete: boolean;
  firstStartSec: number;
  lastEndSec: number;
  /** Trous francs (>10 s) entre répliques : silences à confirmer, pas masqués. */
  gaps: { start: number; end: number }[];
};

/**
 * Timeline canonique : tri strict, bornes clampées à [0,totalSec],
 * aucun chevauchement (fin bornée au début du suivant), doublons exacts
 * (même moment + même texte) supprimés une seule fois, copies gelées.
 * Après cet appel la liste ne change plus pendant la lecture.
 */
export function canonicalizeTimeline<T extends PipelineSegment>(
  segments: T[],
  totalSec: number
): CanonicalTimeline<T> {
  const sorted = [...segments]
    .filter((s) => s && s.text?.trim() && s.endSec > s.startSec)
    .map((s) => ({
      ...s,
      startSec: Math.max(0, Math.min(totalSec, s.startSec)),
      endSec: Math.max(0, Math.min(totalSec, s.endSec)),
    }))
    .filter((s) => s.endSec > s.startSec)
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const out: T[] = [];
  const seen = new Set<string>();
  for (const seg of sorted) {
    const key = `${seg.startSec.toFixed(1)}|${seg.text.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const prev = out[out.length - 1];
    if (prev && seg.startSec < prev.endSec) {
      prev.endSec = Math.max(prev.startSec + 0.3, seg.startSec);
      if (prev.endSec <= prev.startSec) out.pop();
    }
    out.push(seg);
  }
  const gaps: { start: number; end: number }[] = [];
  for (let i = 1; i < out.length; i++) {
    if (out[i].startSec - out[i - 1].endSec > 10) {
      gaps.push({ start: out[i - 1].endSec, end: out[i].startSec });
    }
  }
  const firstStartSec = out.length ? out[0].startSec : Number.POSITIVE_INFINITY;
  const lastEndSec = out.length ? out[out.length - 1].endSec : 0;
  return {
    segments: out.map((s) => Object.freeze(s)),
    complete: speechCoverageHoles(out, totalSec).length === 0,
    firstStartSec,
    lastEndSec,
    gaps,
  };
}


export type SpeechHole = { start: number; end: number; kind: "head" | "gap" | "tail" };
export type SilenceRange = { start: number; end: number };

/**
 * Trous de parole NON prouvés (Olivier 31/12 : 100 % affiché alors que
 * des séquences de parole n'étaient pas doublées). L'ancien critère
 * acceptait un dernier segment à totalSec-20 et ignorait les trous.
 * Ici : tête > 2,5 s, trou interne > 6 s ou queue > 2,5 s = trou à
 * régénérer de façon ciblée, sauf si une réanalyse ciblée a confirmé
 * le silence sur exactement cette plage (verifiedSilence).
 */
export function speechCoverageHoles(
  segments: PipelineSegment[],
  totalSec: number,
  verifiedSilence: SilenceRange[] = []
): SpeechHole[] {
  if (!(totalSec > 0)) return [{ start: 0, end: 0, kind: "head" }];
  const sorted = [...segments]
    .filter((seg) => seg && seg.text?.trim() && seg.endSec > seg.startSec)
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  const holes: SpeechHole[] = [];
  const verified = (start: number, end: number) =>
    verifiedSilence.some((r) => r.start <= start + 0.5 && r.end >= end - 0.5);
  if (sorted.length === 0) {
    if (!verified(0, totalSec)) holes.push({ start: 0, end: totalSec, kind: "head" });
    return holes;
  }
  const first = sorted[0];
  if (first.startSec > 2.5 && !verified(0, first.startSec)) {
    holes.push({ start: 0, end: first.startSec, kind: "head" });
  }
  let prevEnd = first.endSec;
  for (let i = 1; i < sorted.length; i++) {
    const seg = sorted[i];
    if (seg.startSec - prevEnd > 6 && !verified(prevEnd, seg.startSec)) {
      holes.push({ start: prevEnd, end: seg.startSec, kind: "gap" });
    }
    prevEnd = Math.max(prevEnd, seg.endSec);
  }
  if (totalSec - prevEnd > 2.5 && !verified(prevEnd, totalSec)) {
    holes.push({ start: prevEnd, end: totalSec, kind: "tail" });
  }
  return holes;
}

/**
 * Découpage des fenêtres de réanalyse d'un trou de parole.
 * Tête : 30 s max (fenêtre de démarrage prouvée ; 0-61 s en focusStart
 * faisait sauter le début au modèle et tronquait le JSON, Kevin 31/12).
 * Autres trous : 60 s, inchangés.
 */
export function splitSpeechHoleWindows(
  hole: SpeechHole
): { start: number; end: number; kind: SpeechHole["kind"] }[] {
  const step = hole.kind === "head" ? 30 : 60;
  const windows: { start: number; end: number; kind: SpeechHole["kind"] }[] = [];
  for (let start = hole.start; start < hole.end; start += step) {
    windows.push({ start, end: Math.min(hole.end, start + step), kind: hole.kind });
  }
  return windows;
}

/**
 * Budget d'échec rapide du début : la fenêtre de démarrage tentée
 * (2 essais bornés dans la boucle) et toujours en échec, hors limite
 * par minute prouvée, = conclure tout de suite. Jamais 6 rounds
 * aveugles qui figent la préparation à 0 % pendant 11 minutes.
 */
export function startFailFast(args: {
  focusWindowTried: boolean;
  focusWindowStillFailed: boolean;
  failureReason: string | null;
}): boolean {
  if (!args.focusWindowTried || !args.focusWindowStillFailed) return false;
  return args.failureReason !== "rate_limit_minute";
}

/** Timeout client aligné sur la route (maxDuration 60 s) : jamais 2x60 s. */
export function scriptWindowTimeoutMs(focusStart: boolean): number {
  return focusStart ? 55000 : 65000;
}

/**
 * État cohérent erreur/préparation : un message « Réessaie » implique
 * préparation fermée et bouton Réessayer visible et actif ; une
 * préparation en cours n'affiche aucun message d'erreur.
 */
export function dubErrorStateCoherent(args: {
  hasError: boolean;
  loading: boolean;
}): { showRetry: boolean; showPreparing: boolean } {
  return {
    showRetry: args.hasError && !args.loading,
    showPreparing: args.loading && !args.hasError,
  };
}

/**
 * Clipping natif Gemini par fenêtre d'analyse : le modèle ne voit que
 * la tranche demandée (videoMetadata start/endOffset sur la Part
 * fileData). Sans clipping, la fenêtre n'existait que dans le prompt
 * et le modèle lite, recevant la vidéo entière, sautait le début
 * (Kevin 31/12 : début non analysé malgré fenêtre 0-30 s).
 */
export function geminiVideoClip(
  startSec: number,
  endSec: number
): { startOffset: string; endOffset: string } | null {
  const start = Math.max(0, Math.floor(startSec));
  const end = Math.max(start + 1, Math.ceil(endSec));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { startOffset: `${start}s`, endOffset: `${end}s` };
}

/**
 * Échec de la fenêtre de tête = terminal IMMÉDIAT (Kevin 31/12 :
 * message début non analysé en <45 s puis préparation figée à 13 %
 * cinq minutes, aucun Réessayer actif). Évalué dès la fenêtre de tête
 * terminée, jamais en fin de round après toutes les tranches.
 * Seule une limite par minute prouvée retente dans le round.
 */
export function headWindowTerminal(args: {
  isHeadWindow: boolean;
  headHoleSec: number;
  windowFailed: boolean;
  failureReason: string | null;
}): boolean {
  if (!args.isHeadWindow) return false;
  if (args.failureReason === "rate_limit_minute") return false;
  return args.windowFailed || args.headHoleSec > 10;
}

export function isSpeechCoverageComplete(
  segments: PipelineSegment[],
  totalSec: number,
  verifiedSilence: SilenceRange[] = []
): boolean {
  return segments.length > 0 && speechCoverageHoles(segments, totalSec, verifiedSilence).length === 0;
}

/** Durée RÉELLE : aucun plancher artificiel (un Short de 18 s reste 18 s). */
export function realDurationSec(playerSec: number, labelSec: number): number {
  if (Number.isFinite(playerSec) && playerSec > 0) return playerSec;
  if (Number.isFinite(labelSec) && labelSec > 0) return labelSec;
  return 240;
}

/**
 * Position d'activation : lancement explicite sans position demandée =
 * début de la vidéo (toute la parole doublée, jamais l'original du
 * début puis la voix en retard). Position demandée proche du début de
 * parole = retour à 0 pour ne manquer aucune première réplique.
 * Position demandée en cours de vidéo (bascule de langue) = conservée.
 */
export function activationStartSec(
  firstSpeechStartSec: number,
  requestedPos?: number
): number {
  if (requestedPos === undefined || !Number.isFinite(requestedPos)) return 0;
  if (requestedPos <= Math.max(0, firstSpeechStartSec) + 2) return 0;
  return Math.max(0, requestedPos);
}

export type DubDifficulty = {
  /** 0 (facile) .. 100 (très difficile). */
  score: number;
  speakerCount: number;
  /** Unités de travail réelles : pondère la progression, pas un minuteur. */
  workUnits: number;
};

/**
 * Difficulté analysée : durée, nombre d'intervenants, diversité
 * sexe/maturité (enfant/senior), tons distincts, densité de répliques.
 * Une vidéo de 9 min mono-intervenant ne prend pas le même temps de
 * préparation qu'une vidéo de 50 min multi-intervenants (Olivier 31/12).
 */
export function dubDifficulty(
  segments: PipelineSegment[],
  speakers: PipelineSpeaker[],
  totalSec: number
): DubDifficulty {
  const speakerCount = Math.max(
    speakers.length,
    new Set(segments.map((s) => s.speakerId ?? "S1")).size,
    segments.length ? 1 : 0
  );
  const genders = new Set(speakers.map((s) => s.gender).filter(Boolean));
  const ages = new Set(
    [...speakers.map((s) => s.ageGroup), ...segments.map((s) => s.ageGroup)].filter(Boolean)
  );
  const tones = new Set(
    [...speakers.map((s) => s.tone), ...segments.map((s) => s.tone)].filter(Boolean)
  );
  const density = totalSec > 0 ? segments.length / (totalSec / 60) : 0; // répliques/min
  let score = 0;
  score += Math.min(30, (totalSec / 60) * 1.2); // durée
  score += Math.min(25, Math.max(0, speakerCount - 1) * 8); // intervenants
  score += Math.min(15, Math.max(0, genders.size - 1) * 8 + Math.max(0, ages.size - 1) * 5);
  if (ages.has("child") || ages.has("senior")) score += 8; // maturités extrêmes
  score += Math.min(10, Math.max(0, tones.size - 1) * 3);
  score += Math.min(12, Math.max(0, density - 4) * 1.5); // densité
  score = Math.round(Math.min(100, score));
  const workUnits = Math.max(
    1,
    Math.round(segments.length * (1 + score / 100) + totalSec / 30)
  );
  return { score, speakerCount, workUnits };
}

/**
 * Progression des étapes RÉELLES du pipeline : script 30 %, voix 55 %,
 * assemblage 15 %. Jamais 100 % avant la piste assemblée (plafond 99),
 * jamais un pourcentage de remplissage : chaque ratio est mesuré
 * (couverture script, voix prêtes/total, assemblage terminé ou non).
 * Le cache réutilisé est signalé à part (fromCache), jamais compté
 * comme du travail instantané.
 */
export function pipelineProgressPct(args: {
  scriptRatio: number;
  voiceRatio: number;
  assemblyDone: boolean;
}): number {
  const clamp = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  const pct =
    clamp(args.scriptRatio) * 30 +
    clamp(args.voiceRatio) * 55 +
    (args.assemblyDone ? 15 : 0);
  const provenComplete =
    args.assemblyDone && clamp(args.scriptRatio) >= 1 && clamp(args.voiceRatio) >= 1;
  return provenComplete ? 100 : Math.min(99, Math.floor(pct));
}

/** Budget de durée d'une réplique : ~2,3 mots/s en doublage naturel. */
export function durationBudget(text: string, windowSec: number) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const estimatedSec = words / 2.3;
  return {
    words,
    estimatedSec,
    fits: estimatedSec <= windowSec + 0.5,
    overflowSec: Math.max(0, estimatedSec - windowSec),
  };
}

/**
 * Placement mesuré d'un audio TTS dans sa fenêtre : vitesse bornée
 * naturelle (0,92-1,12), débordement résiduel explicite. Un débordement
 * franc déclenche une régénération plus courte, jamais une coupe.
 */
export function measuredPlacement(measuredSec: number, windowSec: number) {
  const window = Math.max(1.5, windowSec);
  if (!Number.isFinite(measuredSec) || measuredSec <= 0) {
    return { rate: 1, placedSec: 0, overflowSec: 0, needsShorter: false };
  }
  const rate = Math.min(1.12, Math.max(0.92, measuredSec / window));
  const placedSec = measuredSec / rate;
  const overflowSec = Math.max(0, placedSec - window);
  return { rate, placedSec, overflowSec, needsShorter: overflowSec > 0.6 };
}

/**
 * Poignée de démarrage synchronisée (replay/réactivation, Kevin
 * 31/12 : courte phrase du début sautée au replay, fragment parasite
 * à la réactivation). La piste ne démarre que lorsque le lecteur
 * joue RÉELLEMENT près de la cible (seek/buffering terminés) et que
 * la piste est prête recalée sur la même cible : aucun fragment
 * n'est consommé pendant le buffering, puis recalé en avant.
 */
export function synchronizedStartReady(args: {
  playerState: number;
  playerTimeSec: number;
  targetSec: number;
  audioReadyState: number;
  audioTimeSec: number;
}): boolean {
  return (
    args.playerState === 1 &&
    Number.isFinite(args.playerTimeSec) &&
    Math.abs(args.playerTimeSec - args.targetSec) <= 0.75 &&
    args.audioReadyState >= 2 &&
    Math.abs(args.audioTimeSec - args.targetSec) <= 0.35
  );
}

/**
 * Le lecteur a dépassé la cible avant que la piste ait démarré
 * (buffering/seek) : repartir de la cible plutôt que sauter la
 * première phrase en recalant la piste en avant.
 */
export function startOvershootSec(playerTimeSec: number, targetSec: number): number {
  if (!Number.isFinite(playerTimeSec)) return 0;
  return Math.max(0, playerTimeSec - targetSec);
}

export function shouldRestartSynchronizedStart(
  playerTimeSec: number,
  targetSec: number
): boolean {
  return startOvershootSec(playerTimeSec, targetSec) > 0.75;
}

/** Timecode exact de démarrage de la piste : celui du lecteur, borné à la cible. */
export function synchronizedAudioStartSec(
  playerTimeSec: number,
  targetSec: number
): number {
  if (!Number.isFinite(playerTimeSec)) return Math.max(0, targetSec);
  return Math.min(
    Math.max(0, targetSec) + 0.75,
    Math.max(Math.max(0, targetSec), playerTimeSec)
  );
}

/**
 * Progression de lecture honnête : 100 % à la fin RÉELLE. L'état
 * « fin » du lecteur (0) vaut 100 % même si le timecode est retombé
 * ou resté sous le seuil (Kevin 31/12 : 99 % à 9:57 malgré la
 * couverture complète prouvée).
 */
export function playbackProgressPct(args: {
  playerState: number;
  currentTimeSec: number;
  durationSec: number;
}): number {
  if (args.playerState === 0) return 100;
  if (!(args.durationSec > 0) || !Number.isFinite(args.currentTimeSec)) return 0;
  if (args.currentTimeSec >= args.durationSec - 0.5) return 100;
  return Math.min(
    99,
    Math.max(0, Math.round((args.currentTimeSec / args.durationSec) * 100))
  );
}

/** Réplique affichée à l'instant t sur la timeline figée (ou null = silence). */
export function captionAt<T extends PipelineSegment>(
  segments: T[],
  tSec: number
): T | null {
  let lo = 0;
  let hi = segments.length - 1;
  let found: T | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segments[mid].startSec <= tSec) {
      found = segments[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found && tSec < found.endSec + 0.25 ? found : null;
}

/**
 * Reprise à la position (Olivier 31/12 : qualité audible, intuitif,
 * autonome tous types de vidéos). Désactiver puis réactiver dans la
 * même langue reprend EXACTEMENT où l'utilisateur s'était arrêté,
 * piste en cache sans rechargement. Fin de vidéo (état 0) ou position
 * collée à la fin = retour à zéro (replay), jamais reprise fantôme.
 */
export function resumePositionSec(args: {
  playerState: number;
  playerTimeSec: number;
  durationSec: number;
}): number {
  if (args.playerState === 0) return 0;
  if (!Number.isFinite(args.playerTimeSec) || args.playerTimeSec <= 0) return 0;
  if (args.durationSec > 0 && args.playerTimeSec >= args.durationSec - 0.5) return 0;
  return args.durationSec > 0
    ? Math.min(args.playerTimeSec, args.durationSec)
    : args.playerTimeSec;
}

/**
 * Échantillonnage CONSTANT 24 kHz, lecture = export, quelle que soit
 * la durée. L'ancien abaissement 16 kHz après 30 min / 12 kHz après
 * 1 h rendait la voix étouffée sur les vidéos longues et la piste lue
 * différente en qualité de l'export (24 kHz).
 */
export const DUB_SAMPLE_RATE = 24000;
export function dubSampleRate(_totalSec: number): number {
  return DUB_SAMPLE_RATE;
}

/**
 * Gain de normalisation par réplique : les voix Edge MP3 et Gemini
 * n'ont pas le même niveau, d'où des sauts de volume entre répliques
 * et intervenants. Cible RMS parole confortable (~-20 dBFS), gain
 * borné ±6 dB, jamais le pic poussé au-delà du plafond doux.
 * Silence (RMS quasi nul) : gain 1, on n'amplifie pas du bruit.
 */
export function segmentGain(rms: number, peak: number): number {
  if (!Number.isFinite(rms) || rms < 0.001 || !(peak > 0)) return 1;
  let gain = 0.1 / rms;
  gain = Math.max(0.5, Math.min(2, gain));
  if (peak * gain > 0.89) gain = 0.89 / peak;
  return gain;
}

/**
 * Fondu d'entrée/sortie par réplique (anti-clic aux frontières) :
 * 12 ms, borné au quart de la réplique pour les très courtes
 * (dialogue rapide) afin de ne jamais manger la parole.
 */
export function fadeDurationSec(placedSec: number): number {
  if (!Number.isFinite(placedSec) || placedSec <= 0) return 0;
  return Math.min(0.012, placedSec / 4);
}

/**
 * Limiteur doux de la piste assemblée : les chevauchements de
 * répliques (dialogue rapide / multi-intervenants) s'additionnent et
 * écrêtaient en dur. Compression progressive en tangente hyperbolique
 * au-delà de 0,89 (~-1 dBFS), identité en dessous : aucun écrêtage,
 * niveau perçu conservé.
 */
export function softLimitSample(sample: number): number {
  const abs = Math.abs(sample);
  if (!(abs > 0.89)) return sample;
  return (
    Math.sign(sample) *
    (0.89 + 0.1 * Math.tanh((abs - 0.89) / 0.1))
  );
}

export function applySoftLimiter(samples: Float32Array): Float32Array {
  for (let i = 0; i < samples.length; i++) {
    samples[i] = softLimitSample(samples[i]);
  }
  return samples;
}

/**
 * Dérive douce piste/lecteur : l'ancien seek sec dès 0,35 s d'écart
 * (vérifié toutes les 250 ms) produisait un saut audible. Ici :
 * écart <= 0,12 s = rien ; écart modéré = micro-ajustement de vitesse
 * borné (±4 %, hauteur préservée par preservesPitch côté lecteur) qui
 * résorbe l'écart en quelques secondes sans saut ; grand écart
 * (> 0,6 s, seek manuel / buffering long) = seek franc unique.
 * diff > 0 : piste en avance -> ralentir ; diff < 0 : accélérer.
 */
export function driftCorrection(
  audioTimeSec: number,
  playerTimeSec: number
): { action: "none" | "rate" | "seek"; rate: number } {
  const diff = audioTimeSec - playerTimeSec;
  if (!Number.isFinite(diff) || Math.abs(diff) <= 0.12) {
    return { action: "none", rate: 1 };
  }
  if (Math.abs(diff) > 0.6) return { action: "seek", rate: 1 };
  const adjust = Math.min(0.04, Math.abs(diff) * 0.06);
  return { action: "rate", rate: diff > 0 ? 1 - adjust : 1 + adjust };
}
