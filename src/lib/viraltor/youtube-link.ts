/**
 * Reconnaissance d'un lien vidéo YouTube collé dans la recherche Viraltor
 * (demande d'Olivier, 31/12/2026 : un lien collé doit trouver la vidéo
 * exacte sur YouTube, pas partir en recherche texte multilingue).
 *
 * Formats acceptés : youtu.be/ID, youtube.com/watch?v=ID (paramètres
 * supplémentaires tolérés), /shorts/ID, /live/ID, /embed/ID, /v/ID,
 * sous-domaines www/m/music, youtube-nocookie, lien sans schéma,
 * lien entouré de texte, et ID seul de 11 caractères.
 *
 * Protection de la recherche texte : un mot ordinaire de 11 lettres
 * (ex. « programming ») n'est PAS pris pour un ID. Un ID seul n'est
 * reconnu que s'il contient un chiffre, un tiret ou un underscore,
 * ce qui couvre l'immense majorité des IDs réels sans hijacker
 * une requête texte.
 */

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

function validId(candidate: string | null | undefined): string | null {
  if (!candidate) return null;
  const id = candidate.trim();
  return VIDEO_ID_RE.test(id) ? id : null;
}

function idFromUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be" || host === "www.youtu.be") {
    return validId(segments[0]);
  }
  if (!YOUTUBE_HOSTS.has(host)) return null;

  const [first, second] = segments;
  if (first === "watch") return validId(url.searchParams.get("v"));
  if (first === "shorts" || first === "live" || first === "embed" || first === "v") {
    return validId(second);
  }
  if (first === "attribution_link") {
    const inner = url.searchParams.get("u");
    if (inner) {
      try {
        return idFromUrl(new URL(inner, "https://www.youtube.com"));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Renvoie l'ID vidéo YouTube si la saisie est un lien vidéo (ou un ID
 * seul plausible), sinon null : la saisie part alors en recherche
 * texte multilingue normale.
 */
export function parseYouTubeVideoId(input: string): string | null {
  const raw = input.trim().replace(/^<|>$/g, "").trim();
  if (!raw) return null;

  // ID seul plausible (voir protection recherche texte ci-dessus)
  if (VIDEO_ID_RE.test(raw) && /[0-9_-]/.test(raw)) return raw;

  // Lien éventuellement entouré de texte : on isole le premier token
  // qui ressemble à un lien YouTube.
  const tokens = raw.split(/\s+/);
  const candidates = tokens.filter((t) =>
    /(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(t)
  );
  if (candidates.length === 0) return null;

  for (const token of candidates) {
    const cleaned = token.replace(/^[("'<]+|[)"'>.,;]+$/g, "");
    const withScheme = /^https?:\/\//i.test(cleaned)
      ? cleaned
      : `https://${cleaned.replace(/^\/\//, "")}`;
    try {
      const id = idFromUrl(new URL(withScheme));
      if (id) return id;
    } catch {
      // token illisible : essayer le suivant
    }
  }
  return null;
}
