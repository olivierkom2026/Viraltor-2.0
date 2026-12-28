/**
 * Détection prudente du doublage automatique YouTube dans la langue cible.
 *
 * Contexte (28/12/2026) : sur une vidéo déjà doublée automatiquement par
 * YouTube (ex. Kevin Trudeau en FR), la piste FR de YouTube jouée à 12 %
 * sous la voix Viraltor produit un écho décalé (phrases répétées ×2-3)
 * qu'aucune garde Viraltor ne peut supprimer. Olivier a choisi : baisser
 * l'original à 0 % UNIQUEMENT quand YouTube double déjà dans la langue
 * choisie ; partout ailleurs, le curseur Original reste actif et réglable.
 *
 * Limite honnête : l'API iframe officielle de YouTube n'expose pas les
 * pistes audio et ne prouve jamais quelle piste est servie. La détection
 * combine donc des signaux, du plus fort au plus faible :
 *  1. piste audio dans la langue cible exposée par le lecteur
 *     (méthodes non documentées getAvailableAudioTracks/getAudioTrack,
 *     présentes sur certains lecteurs seulement) — signal fort ;
 *  2. piste de sous-titres dans la langue cible (getOption captions
 *     tracklist) ET (titre servi par le lecteur différent du titre
 *     original connu — YouTube traduit le titre quand son doublage
 *     automatique est actif — OU piste de sous-titres courante déjà
 *     dans la langue cible) — signal probable, en combinaison ;
 *  3. piste de sous-titres cible seule : insuffisant (beaucoup de
 *     vidéos ont des sous-titres traduits sans doublage audio) —
 *     comportement actuel inchangé.
 * Aucune extraction de l'audio YouTube, aucune promesse de détection.
 */

export type YtAutoDubAssessment = {
  /** true = original à couper pendant le doublage Viraltor (choix Olivier). */
  detected: boolean;
  confidence: "high" | "probable" | "none";
  reason:
    | "audio-track"
    | "captions+translated-title"
    | "captions+current-track"
    | "captions+translated-title-match"
    | "captions+title-in-target-lang"
    | "none";
};

function normLang(code: string | null | undefined): string {
  return (code ?? "").trim().toLowerCase().split(/[-_]/)[0];
}

/**
 * Extrait les codes de langue d'une liste de pistes exposée par le
 * lecteur, quel que soit le format réel (non documenté et variable
 * selon les lecteurs) : languageCode, language, lang, ou id du type
 * "fr", "fr-FR", ".fr", "a.fr". Sans cela, une piste cible présente
 * mais décrite autrement que par languageCode restait invisible et
 * la détection ne se déclenchait jamais (retest Kevin 28/12).
 */
export function langCodesFromTracks(tracks: unknown): string[] {
  if (!Array.isArray(tracks)) return [];
  const out: string[] = [];
  for (const tr of tracks) {
    if (!tr || typeof tr !== "object") continue;
    const o = tr as Record<string, unknown>;
    const candidates = [o.languageCode, o.language, o.lang, o.id, o.code];
    for (const c of candidates) {
      if (typeof c !== "string" || !c.trim()) continue;
      const code = normLang(c.replace(/^a\./, "").replace(/^\./, ""));
      // Un id opaque (hash, "0", "track1") n'est pas un code de langue.
      if (/^[a-z]{2,3}$/.test(code)) { out.push(code); break; }
    }
  }
  return out;
}

export function langCodeFromTrack(track: unknown): string | null {
  if (!track || typeof track !== "object") return null;
  const codes = langCodesFromTracks([track]);
  return codes[0] ?? null;
}

function normTitle(title: string | null | undefined): string {
  return (title ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

const TITLE_STOPWORDS: Record<string, string[]> = {
  fr: ["vous","votre","vos","être","etes","êtes","comment","pourquoi","avec","dans","pour","qui","que","les","des","une","est","sur","plus","devenir","riche","prouvez"],
  es: ["usted","cómo","como","porque","para","con","los","las","una","del","que","quieres","ser","rico"],
  en: ["you","your","how","why","with","the","and","want","prove"],
  de: ["sie","ihr","wie","warum","mit","und","die","das","werden"],
  pt: ["você","voce","como","porque","para","com","os","as","quer","ser"],
  it: ["voi","come","perché","perche","con","gli","che","vuoi","essere"],
};

/** Le titre semble-t-il écrit dans `lang` (mots-outils, au moins 2) ? */
export function titleLooksLikeLang(title: string | null | undefined, lang: string): boolean {
  const words = normTitle(title).split(/[^\p{L}]+/u).filter(Boolean);
  const stops = TITLE_STOPWORDS[normLang(lang)] ?? [];
  if (!words.length || !stops.length) return false;
  const hits = words.filter((w) => stops.includes(w)).length;
  return hits >= 2;
}

export function assessYtAutoDub(input: {
  targetLang: string;
  originalLang: string;
  /** Langues des pistes audio exposées par le lecteur (souvent vide). */
  audioTrackLangs?: string[];
  /** Langues des pistes de sous-titres exposées par le lecteur. */
  captionTrackLangs?: string[];
  /** Langue de la piste de sous-titres courante du lecteur, si exposée. */
  currentCaptionLang?: string | null;
  /** Titre servi par le lecteur (getVideoData), si disponible. */
  playerTitle?: string | null;
  /** Titre original connu (résultat de recherche Viraltor). */
  originalTitle?: string | null;
  /** Titre traduit par Viraltor dans la langue cible, si connu. */
  translatedTitle?: string | null;
}): YtAutoDubAssessment {
  const target = normLang(input.targetLang);
  const original = normLang(input.originalLang);
  // Même langue que l'original : pas de doublage YouTube à éviter.
  if (!target || target === original) {
    return { detected: false, confidence: "none", reason: "none" };
  }

  const audioLangs = (input.audioTrackLangs ?? []).map(normLang).filter(Boolean);
  if (audioLangs.includes(target)) {
    return { detected: true, confidence: "high", reason: "audio-track" };
  }

  const captionLangs = (input.captionTrackLangs ?? []).map(normLang).filter(Boolean);
  const playerTitle = normTitle(input.playerTitle);
  const originalTitle = normTitle(input.originalTitle);
  const titleTranslated =
    playerTitle.length > 0 && originalTitle.length > 0 && playerTitle !== originalTitle;
  if (captionLangs.includes(target) && titleTranslated) {
    return { detected: true, confidence: "probable", reason: "captions+translated-title" };
  }
  // Gestion automatique demandée par Olivier (28/12, pas de bouton
  // manuel) : signaux combinés supplémentaires, toujours jamais les
  // sous-titres cible seuls. Titre servi par le lecteur égal au titre
  // traduit Viraltor, ou titre (lecteur ou recherche) déjà écrit dans
  // la langue cible alors que la vidéo est dans une autre langue :
  // YouTube sert alors ses métadonnées traduites, ce qui accompagne
  // son doublage automatique. Risque résiduel honnête : une vidéo
  // normale aux métadonnées traduites sans piste audio doublée
  // verrait l'original coupé pendant le doublage Viraltor uniquement
  // (curseur conservé/restauré, réactivation manuelle possible).
  const translatedTitle = normTitle(input.translatedTitle);
  if (
    captionLangs.includes(target) &&
    playerTitle.length > 0 &&
    translatedTitle.length > 0 &&
    playerTitle === translatedTitle &&
    playerTitle !== originalTitle
  ) {
    return { detected: true, confidence: "probable", reason: "captions+translated-title-match" };
  }
  if (
    captionLangs.includes(target) &&
    (titleLooksLikeLang(input.playerTitle, target) ||
      titleLooksLikeLang(input.originalTitle, target))
  ) {
    return { detected: true, confidence: "probable", reason: "captions+title-in-target-lang" };
  }
  // Piste courante déjà dans la langue cible, en combinaison avec la
  // présence de cette piste dans la liste : jamais les sous-titres
  // cible seuls (une vidéo normale peut avoir des sous-titres traduits
  // sans doublage audio — on ne coupe jamais l'original à tort).
  if (
    captionLangs.includes(target) &&
    normLang(input.currentCaptionLang) === target
  ) {
    return { detected: true, confidence: "probable", reason: "captions+current-track" };
  }

  return { detected: false, confidence: "none", reason: "none" };
}
