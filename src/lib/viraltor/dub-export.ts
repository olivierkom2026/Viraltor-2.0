/**
 * Export de la piste audio doublée (fonction premium).
 *
 * On exporte UNIQUEMENT l'audio généré par Viraltor (segments TTS assemblés
 * aux bons timecodes, silences préservés, volume du curseur appliqué).
 * On ne télécharge ni ne remuxe la vidéo YouTube : ses conditions
 * d'utilisation et les droits d'auteur l'interdisent, et ce serait un
 * risque direct pour le SaaS. La voie « vidéo muxée » est documentée dans
 * docs/dubbing-pro-and-voice-plan.md pour les vidéos appartenant à
 * l'utilisateur (uploadées par lui), pas pour YouTube.
 */

export type ExportSegment = { startSec: number; endSec: number };

export type ExportPlan = {
  /** Durée totale de la piste exportée (secondes). */
  totalDurationSec: number;
  /** Index des segments prêts à exporter. */
  readyIndexes: number[];
  /** Index des segments pas encore générés (export partiel si non vide). */
  missingIndexes: number[];
  complete: boolean;
};

export function planDubExport(
  segments: ExportSegment[],
  readyIndexes: ReadonlySet<number>,
  videoDurationSec: number
): ExportPlan {
  const ready: number[] = [];
  const missing: number[] = [];
  segments.forEach((_, i) => {
    (readyIndexes.has(i) ? ready : missing).push(i);
  });
  const lastEnd = segments.reduce((max, s) => Math.max(max, s.endSec), 0);
  return {
    // Durée EXACTEMENT celle de la vidéo (retour Olivier 28/12 : un short
    // de 53 s donnait un audio de 1 min nette). lastEnd ne sert que si la
    // durée vidéo est inconnue.
    totalDurationSec: videoDurationSec > 0 ? videoDurationSec : lastEnd,
    readyIndexes: ready,
    missingIndexes: missing,
    complete: segments.length > 0 && missing.length === 0,
  };
}

/** Vitesse de lecture d'un segment, identique à la lecture synchronisée. */
export function exportPlaybackRate(bufferDurationSec: number, windowSec: number): number {
  const window = Math.max(2, windowSec);
  if (!Number.isFinite(bufferDurationSec) || bufferDurationSec <= 0) return 1;
  // Même borne que la lecture (dubVoiceRate) : export identique à l'écoute.
  return Math.min(1.25, Math.max(0.92, bufferDurationSec / window));
}

/** Nom de fichier clair : titre nettoyé + langue + suffixe doublage. */
export function dubExportFilename(title: string, lang: string, partial: boolean): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .toLowerCase();
  return `${slug || "viraltor"}-doublage-${lang.toLowerCase().slice(0, 2)}${partial ? "-partiel" : ""}.wav`;
}

/** Encode des échantillons mono Float32 [-1, 1] en WAV PCM 16 bits. */
export function encodeWavPcm16(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytesPerSample = 2;
  const dataLength = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataLength, true);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * bytesPerSample, Math.round(clamped * 32767), true);
  }
  return new Uint8Array(buffer);
}
