/**
 * Normalisation douce du volume (loudness) pour l'audio PCM 16 bits du TTS.
 *
 * But : des répliques au niveau régulier d'un segment à l'autre (et d'un
 * intervenant à l'autre) sonnent plus professionnelles et plus humaines,
 * sans toucher aux timings. Gain prudent (max +6 dB, jamais d'écrêtage dur :
 * limiteur doux en tangente hyperbolique au-delà de 0,89).
 */

const TARGET_RMS = 0.1; // ≈ -20 dBFS, niveau de parole confortable
const MAX_GAIN = 2.0; // +6 dB maximum
const MIN_GAIN = 0.5; // -6 dB maximum
const SOFT_CEILING = 0.89; // ≈ -1 dBFS

/** Normalise un buffer PCM16 little-endian mono. Retourne un nouveau buffer. */
export function normalizePcm16(pcm: Uint8Array): Uint8Array {
  const sampleCount = Math.floor(pcm.length / 2);
  if (sampleCount === 0) return pcm;
  const view = new DataView(pcm.buffer, pcm.byteOffset, sampleCount * 2);

  let sumSquares = 0;
  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = view.getInt16(i * 2, true) / 32768;
    sumSquares += sample * sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }
  const rms = Math.sqrt(sumSquares / sampleCount);
  if (rms < 0.001 || peak === 0) return pcm; // silence : ne rien amplifier

  let gain = TARGET_RMS / rms;
  gain = Math.max(MIN_GAIN, Math.min(MAX_GAIN, gain));
  // Ne jamais pousser le pic au-delà du plafond doux par le seul gain
  if (peak * gain > SOFT_CEILING) gain = SOFT_CEILING / peak;
  if (Math.abs(gain - 1) < 0.03) return pcm; // déjà au bon niveau

  const out = new Uint8Array(sampleCount * 2);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < sampleCount; i++) {
    let sample = (view.getInt16(i * 2, true) / 32768) * gain;
    // Limiteur doux : compression progressive au-delà du plafond
    const abs = Math.abs(sample);
    if (abs > SOFT_CEILING) {
      sample =
        Math.sign(sample) *
        (SOFT_CEILING + (1 - SOFT_CEILING) * Math.tanh((abs - SOFT_CEILING) / (1 - SOFT_CEILING)));
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    outView.setInt16(i * 2, Math.round(clamped * 32767), true);
  }
  return out;
}
