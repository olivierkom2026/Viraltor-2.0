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
  // Clause courte (>= 3 mots) répétée immédiatement : retest Kevin
  // Trudeau, phrases courtes redites x3-5 que le seuil de 4 mots laissait passer.
  for (let size = Math.min(12, Math.floor(words.length / 2)); size >= 3; size--) {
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
  if (shorter.length >= 4 && shorter.length / longer.length >= 0.7) {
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
  return union > 0 && intersection / union >= 0.8;
}

const STOPWORDS = new Set([
  "les", "des", "une", "est", "dans", "que", "qui", "pour", "pas", "sur",
  "avec", "vous", "nous", "ils", "elle", "être", "avoir", "faire", "mais",
  "alors", "donc", "parce", "quand", "comme", "plus", "très", "aussi",
  "the", "and", "that", "with", "have", "this", "will", "your", "from",
  "los", "las", "una", "para", "con", "por", "que", "como", "más",
]);

function contentWords(text: string): Set<string> {
  return new Set(normalizeWords(text).filter((w) => w.length > 2 && !STOPWORDS.has(w)));
}

/**
 * Même passage reformulé (frontière de tranche de script, retest Kevin
 * Trudeau 28/12 : un segment déjà entendu revient en entier au début de
 * la minute 3, texte reformulé par la tranche suivante). Le Jaccard
 * strict (>= 0,8) et les phrases exactes le laissaient passer. Ici :
 * coefficient de recouvrement des mots de contenu >= 0,6 (part du plus
 * petit ensemble retrouvée dans l'autre), au moins 5 mots communs.
 * À n'utiliser que dans une fenêtre temporelle proche (chevauchement ou
 * adjacence), jamais pour effacer un refrain repris plus tard.
 */
export function isSemanticDuplicateText(a: string, b: string): boolean {
  if (isNearDuplicateText(a, b)) return true;
  const setA = contentWords(a);
  const setB = contentWords(b);
  if (setA.size < 3 || setB.size < 3) return false;
  let intersection = 0;
  setA.forEach((w) => {
    if (setB.has(w)) intersection++;
  });
  const smaller = Math.min(setA.size, setB.size);
  // Passage long reformulé : >= 5 mots communs, recouvrement >= 0,6.
  // Phrase courte reformulée (retest Kevin Trudeau x3-5) : seuil plus
  // strict en proportion (>= 0,75) pour ne pas effacer une vraie réponse.
  if (smaller >= 5) return intersection >= 5 && intersection / smaller >= 0.6;
  return intersection >= 3 && intersection / smaller >= 0.75;
}

/** Empreinte normalisée d'une réplique, pour la garde anti-rejeu à la lecture. */
export function textFingerprint(text: string): string {
  return normalizeWords(text).join(" ");
}

/**
 * Empreintes des phrases d'une réplique (>= 4 mots, uniques).
 * Retest 28/12 : « Chuck Norris est un combattant » entendu ×3 alors que
 * la garde comparait les répliques entières — la phrase répétée était
 * noyée dans des segments plus longs, jamais quasi identiques entre eux.
 * La déduplication à la lecture doit donc travailler phrase par phrase.
 * Les réponses courtes expressives (« Oui. », « Six ans ? ») sont exclues.
 */
export function sentenceFingerprints(text: string): string[] {
  const parts = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?…])\s+|(?<=[;:])\s+/)
    .map((p) => normalizeWords(p).join(" "))
    .filter((p) => p.split(" ").filter(Boolean).length >= 3);
  return [...new Set(parts)];
}

export type SpokenEntry = {
  fp: string;
  sentences: string[];
  startSec: number;
  speakerId?: string;
};

/**
 * Une réplique répète-t-elle ce qui a déjà été prononcé dans la fenêtre
 * (30 s de vidéo par défaut), quelle que soit son origine (cache ancien
 * généré avant les correctifs, génération fraîche, traduction) ?
 * Vrai si : réplique quasi identique, OU au moins la moitié de ses mots
 * appartiennent à des phrases déjà prononcées dans la fenêtre.
 */
export function isRepeatedSpokenText(
  text: string,
  spoken: SpokenEntry[],
  startSec: number,
  windowSec = 30,
  speakerId?: string
): boolean {
  const fp = textFingerprint(text);
  if (!fp) return false;
  const recent = spoken.filter(
    (x) => startSec - x.startSec < windowSec && startSec >= x.startSec
  );
  if (recent.length === 0) return false;
  const sameSpeaker = (x: SpokenEntry) =>
    !speakerId || !x.speakerId || x.speakerId === speakerId;
  if (recent.some((x) => sameSpeaker(x) && (x.fp === fp || isNearDuplicateText(x.fp, fp)))) {
    return true;
  }
  // Quasi-doublon dans une fenêtre courte, INDÉPENDAMMENT de
  // l'intervenant (audit 28/12 : un doublon reformulé dont le
  // speakerId change après extension du registre passait toutes les
  // gardes sameSpeaker). Fenêtre courte (20 s) et quasi-identité
  // exigée : une vraie réponse d'un autre intervenant, différente,
  // passe ; un refrain repris plus tard aussi.
  const shortRecent = spoken.filter(
    (x) => startSec - x.startSec < 20 && startSec >= x.startSec
  );
  if (shortRecent.some((x) => x.fp === fp || isNearDuplicateText(x.fp, fp))) {
    return true;
  }
  // Phrase courte noyée dans une réplique récente (ou inverse), même
  // intervenant, fenêtre courte : les seuils phrase/semantique la
  // laissaient passer (retest Kevin Trudeau, phrases courtes x3-5).
  const fpWords = fp.split(" ").filter(Boolean);
  if (fpWords.length >= 2 && fpWords.length <= 6) {
    const shortWindow = spoken.filter(
      (x) => startSec - x.startSec < 45 && startSec >= x.startSec && sameSpeaker(x)
    );
    if (
      shortWindow.some((x) => {
        const other = x.fp.split(" ").filter(Boolean);
        const shorter = fpWords.length <= other.length ? fpWords : other;
        const longer = fpWords.length <= other.length ? other : fpWords;
        return (
          shorter.length >= 2 &&
          shorter.length / longer.length >= 0.5 &&
          ` ${longer.join(" ")} `.includes(` ${shorter.join(" ")} `)
        );
      })
    ) {
      return true;
    }
  }
  // Même passage reformulé réinjecté par une tranche voisine : le
  // doublon est horodaté plus tard que l'original déjà prononcé
  // (retest Kevin Trudeau : relecture en minute 3). Fenêtre 45 s :
  // à 90 s, un vrai refrain repris à la minute suivante était effacé
  // (verify-dub-playback en échec à HEAD, constaté le 28/12).
  const semanticWindow = spoken.filter(
    (x) => startSec - x.startSec < 45 && startSec >= x.startSec
  );
  if (semanticWindow.some((x) => sameSpeaker(x) && isSemanticDuplicateText(x.fp, fp))) {
    return true;
  }
  const sentences = sentenceFingerprints(text);
  if (sentences.length === 0) return false;
  const spokenSentences = new Set(recent.flatMap((x) => x.sentences));
  const totalWords = fp.split(" ").filter(Boolean).length;
  let repeatedWords = 0;
  for (const s of sentences) {
    if (spokenSentences.has(s)) repeatedWords += s.split(" ").length;
  }
  return totalWords > 0 && repeatedWords / totalWords >= 0.5;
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
    // Frontière de tranche : la tranche suivante peut redire, reformulés,
    // plusieurs segments de la fin de la précédente (pas seulement le
    // dernier). On compare aux segments connus se terminant moins de
    // 30 s avant ce segment (fenêtre resserrée le 28/12 : à 90 s, un
    // vrai refrain repris plus tard était effacé), même intervenant,
    // similarité sémantique.
    const boundaryDup = [...existing, ...out].some(
      (r) =>
        seg.startSec - r.endSec < 30 &&
        seg.startSec >= r.startSec - 5 &&
        (seg.speakerId ?? "") === (r.speakerId ?? "") &&
        isSemanticDuplicateText(r.text, seg.text)
    );
    if (boundaryDup) continue;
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

/**
 * Segments génériques/inventés à rejeter (retests live 27/12/2026) :
 * doublage fantôme sur vidéo musique seule et phrases de remplissage
 * sans rapport avec la parole du moment après bascule de langue.
 * On ne rejette que des formulations méta/placeholder sans contenu :
 * une vraie réplique, même courte, passe.
 */
const GENERIC_PATTERNS: RegExp[] = [
  /^\s*[\[(]?\s*(musique|music|música|musica|applaudissements|applause|aplausos|silence|silencio|bruit|ruido|intro|outro)\s*[\])]?\s*\.?\s*$/i,
  /\b(dans cette (vidéo|partie|section)|in this (video|part|section)|en esta (parte|sección)|nesta (parte|seção))\b.*\b(on|nous|il|elle|ils|we|he|she|they|se|ele|ela)\b.*\b(parle|explique|présente|discute|talk|explain|present|discuss|habla|explica|presenta|fala|explica|apresenta)\b/i,
  /\b(le présentateur|la présentatrice|the presenter|the speaker|el presentador|la presentadora|o apresentador|a apresentadora)\b.*\b(explique|dit|parle|présente|explain|say|talk|present|explica|dice|habla|presenta|fala|apresenta)\b/i,
  /^\s*(continuons|poursuivons|let'?s continue|seguimos|continuemos|vamos continuar|continuamos)\b.*\b(vidéo|video|vídeo|sujet|tema|topic|assunto)\b/i,
  /\b(texte traduit|traduction du texte|translated text|texto traducido|texto traduzido|lorem ipsum|placeholder)\b/i,
  /^\s*(\.\.\.|…|xxx+|---)\s*$/,
  // Phrases méta de remplissage inventées (retest 28/12, FR et ES)
  /\b(dans la vidéo d'aujourd'hui|aujourd'hui,? nous allons (parler|découvrir|voir)|bienvenue (dans|sur) (cette vidéo|notre chaîne)|n'oubliez pas de (vous abonner|liker))\b/i,
  /\b(en el video de hoy|hoy vamos a (hablar|ver|descubrir)|bienvenidos a (este video|nuestro canal)|no olviden suscribirse)\b/i,
  /\b(in today's video|today we (will|are going to) (talk|look|discover)|welcome (to|back to) (this video|our channel)|don't forget to subscribe)\b/i,
  /^\s*(alors|donc|eh bien|bueno|entonces|so|well)[,.]?\s+(continuons|poursuivons|seguimos|continuemos|let'?s (continue|go on))\b/i,
];

export function isGenericDubText(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= 2) return true;
  if (/^[\[(].{0,40}[\])]\.?$/.test(t)) return true; // [Musique], (applaudissements)…
  return GENERIC_PATTERNS.some((re) => re.test(t));
}

/** Ne garde que les segments porteurs d'une vraie parole traduite. */
export function filterGenericSegments<T extends { text: string }>(segments: T[]): T[] {
  return segments.filter((seg) => !isGenericDubText(seg.text));
}
