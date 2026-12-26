/**
 * Anti-répétition du doublage (retour d'Olivier, 26/12/2026 : il a cru
 * entendre des répétitions qui se sont rattrapées — on renforce sans
 * toucher aux timings/synchronisation validés).
 *
 * Trois gardes, toutes prudentes (on ne supprime jamais une vraie
 * répétition voulue par l'orateur, ex. un refrain repris plus tard) :
 * 1. phrase/clause répétée immédiatement dans la même réplique ;
 * 2. segment quasi-identique au précédent (ponctuation/casse près) ;
 * 3. doublon à la frontière entre deux tranches de script.
 */

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Supprime une phrase ou une clause (>= 4 mots) répétée immédiatement.
 * Ex. « Voici le secret. Voici le secret. On commence. » -> une seule fois.
 * Les répétitions courtes expressives (« très très bien ») sont conservées.
 */
export function dedupeRepeatedPhrases(text: string): string {
  let out = text.replace(/\s+/g, " ").trim();

  // Phrases adjacentes identiques (ponctuation/casse près)
  const sentences = out.split(/(?<=[.!?…])\s+/);
  const keptSentences: string[] = [];
  for (const sentence of sentences) {
    const norm = normalizeWords(sentence).join(" ");
    const prev = keptSentences[keptSentences.length - 1];
    if (prev && norm && norm === normalizeWords(prev).join(" ")) continue;
    keptSentences.push(sentence);
  }
  out = keptSentences.join(" ");

  // Clause de >= 4 mots répétée immédiatement (boucle TTS/LLM typique)
  const words = out.split(" ");
  for (let size = Math.min(12, Math.floor(words.length / 2)); size >= 4; size--) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i + size * 2 <= words.length; i++) {
        const a = normalizeWords(words.slice(i, i + size).join(" ")).join(" ");
        const b = normalizeWords(words.slice(i + size, i + size * 2).join(" ")).join(" ");
        if (a && a === b) {
          words.splice(i + size, size);
          changed = true;
          break;
        }
      }
    }
  }
  return words.join(" ").replace(/\s+([,.!?;:])/g, "$1").trim();
}

/** Deux répliques sont-elles quasi identiques (mêmes mots, ordre proche) ? */
export function isNearDuplicateText(a: string, b: string): boolean {
  const wa = normalizeWords(a);
  const wb = normalizeWords(b);
  if (wa.length === 0 || wb.length === 0) return false;
  if (wa.join(" ") === wb.join(" ")) return true;
  const shorter = wa.length <= wb.length ? wa : wb;
  const longer = wa.length <= wb.length ? wb : wa;
  // Contenance : la courte est incluse dans la longue et presque aussi longue
  if (shorter.length >= 4 && shorter.length / longer.length >= 0.85) {
    const longerJoined = ` ${longer.join(" ")} `;
    if (longerJoined.includes(` ${shorter.join(" ")} `)) return true;
  }
  // Similarité de Jaccard élevée
  const setA = new Set(wa);
  const setB = new Set(wb);
  let intersection = 0;
  setA.forEach((w) => {
    if (setB.has(w)) intersection++;
  });
  const union = setA.size + setB.size - intersection;
  return union > 0 && intersection / union >= 0.92;
}

export type TimedTextSegment = {
  startSec: number;
  endSec: number;
  text: string;
  speakerId?: string;
};

/**
 * Filtre les segments entrants qui répètent le dernier segment déjà connu
 * (frontière de tranche) ou le segment entrant précédent — uniquement quand
 * ils sont adjacents dans le temps (écart < 3 s) et du même intervenant,
 * pour ne jamais effacer un refrain repris plus tard dans la vidéo.
 */
export function filterAdjacentDuplicates<T extends TimedTextSegment>(
  existing: T[],
  incoming: T[]
): T[] {
  const out: T[] = [];
  let prev: T | undefined = existing[existing.length - 1];
  for (const seg of incoming) {
    if (
      prev &&
      seg.startSec - prev.endSec < 3 &&
      (seg.speakerId ?? "") === (prev.speakerId ?? "") &&
      isNearDuplicateText(prev.text, seg.text)
    ) {
      continue;
    }
    out.push(seg);
    prev = seg;
  }
  return out;
}
