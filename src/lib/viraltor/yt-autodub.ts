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
    | "none";
};

function normLang(code: string | null | undefined): string {
  return (code ?? "").trim().toLowerCase().split(/[-_]/)[0];
}

function normTitle(title: string | null | undefined): string {
  return (title ?? "").trim().toLowerCase().replace(/\s+/g, " ");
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
