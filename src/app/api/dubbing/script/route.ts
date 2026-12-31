import { NextRequest, NextResponse } from "next/server";
import { callViraltorAIWithStatus, type ViraltorAIFailure } from "@/lib/viraltor/ai";
import {
  describeRegistryForPrompt,
  normalizeSpeakers,
  resolveSegmentSpeaker,
  type Speaker,
} from "@/lib/viraltor/speakers";
import {
  dedupeRepeatedPhrases,
  filterGenericSegments,
  isGenericDubText,
  isReformulatedDuplicate,
} from "@/lib/viraltor/voice-text";

export const maxDuration = 60;

const LANG_NAMES: Record<string, string> = {
  fr: "Français",
  en: "English",
  es: "Español",
  pt: "Português",
  de: "Deutsch",
  it: "Italiano",
  ar: "العربية",
  hi: "हिन्दी",
  zh: "中文",
  ja: "日本語",
  ko: "한국어",
  tr: "Türkçe",
};

export type AgeGroup = "child" | "young_adult" | "adult" | "senior";

export type DubSegment = {
  startSec: number;
  endSec: number;
  text: string;
  gender: "male" | "female";
  ageGroup: AgeGroup;
  /** Intervenant stable sur toute la vidéo ("S1", "S2", …) — diarisation. */
  speakerId: string;
  tone: string;
  pace: "calm" | "normal" | "energetic";
};

export type SpeakerProfile = {
  primaryGender: "male" | "female";
  ageGroup: AgeGroup;
  multiSpeaker: boolean;
  tone: string;
  pace: "calm" | "normal" | "energetic";
  /** Registre des intervenants identifiés (transmis de tranche en tranche). */
  speakers?: Speaker[];
};

function parseDurationLabelToSec(label?: string): number {
  if (!label) return 240;
  const parts = label.split(":").map((n) => Number(n));
  if (parts.some((n) => Number.isNaN(n))) return 240;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 240;
}

function fmtSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Nettoie et trie les répliques en PRÉSERVANT les vrais silences/pauses entre les prises de parole
 * (ne comble JAMAIS un silence si le présentateur ne parle pas !).
 */
function sanitizeSpeechAlignedSegments(
  raw: Array<Partial<DubSegment> & { role?: string }>,
  chunkStartSec: number,
  chunkEndSec: number,
  profile: SpeakerProfile,
  registry: Speaker[]
): DubSegment[] {
  const validAge = (v?: string): AgeGroup =>
    v === "child" || v === "young_adult" || v === "adult" || v === "senior"
      ? v
      : profile.ageGroup;

  const filtered = raw.filter(
    (s) =>
      typeof s.startSec === "number" &&
      typeof s.text === "string" &&
      s.text.trim().length > 2 &&
      // Rejet des segments génériques/inventés (musique seule, remplissage)
      !isGenericDubText(s.text)
  );
  // Horodatages RELATIFS vs ABSOLUS (cause racine retest Kevin 29/12 :
  // segments répétés x3-4 puis couverture rompue ~2:30). Le modèle
  // reçoit la vidéo entière : pour une tranche tardive il peut renvoyer
  // soit des timecodes absolus, soit des timecodes relatifs au début de
  // la tranche, soit re-décrire le début de la vidéo. L'ancien code
  // RECALAIT tout segment hors fenêtre dans la tranche
  // (start = max(chunkStart, rawStart)) : le contenu du début était
  // rejoué à chaque tranche, tassé au début de fenêtre, puis plus rien
  // ne couvrait la fin de tranche (anglais seul, script cru complet).
  // Règle transcript horodaté (principe concurrent, sans copie) :
  // un segment n'existe qu'à son horodatage réel dans la fenêtre.
  // - Tous les timecodes dans [0, longueur de tranche] et aucun dans la
  //   fenêtre absolue : relatifs, on ajoute le décalage de tranche.
  // - Sinon : absolus, tout segment hors fenêtre est REJETÉ, jamais
  //   recalé dans la tranche.
  const chunkLen = chunkEndSec - chunkStartSec;
  const starts = filtered.map((s) => s.startSec as number);
  const relativeTimestamps =
    chunkStartSec > 0 &&
    starts.length > 0 &&
    starts.every((v) => v >= 0 && v <= chunkLen + 2) &&
    !starts.some((v) => v >= chunkStartSec - 2);
  const offset = relativeTimestamps ? chunkStartSec : 0;
  const sorted = filtered
    .map((s) => ({
      ...s,
      startSec: (s.startSec as number) + offset,
      endSec: typeof s.endSec === "number" ? s.endSec + offset : s.endSec,
    }))
    .filter(
      (s) =>
        (s.startSec as number) >= chunkStartSec - 2 &&
        (s.startSec as number) < chunkEndSec - 0.5
    )
    .sort((a, b) => (a.startSec as number) - (b.startSec as number));

  const out: DubSegment[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    const text = dedupeRepeatedPhrases(
      (s.text as string).replace(/\s+/g, " ").trim()
    );
    const rawStart = Math.round((s.startSec as number) * 10) / 10;
    // Diarisation d'abord : la déduplication doit connaître
    // l'intervenant réel du segment entrant.
    const speaker = resolveSegmentSpeaker(s, registry, {
      gender: profile.primaryGender,
      ageGroup: profile.ageGroup,
      tone: profile.tone,
      pace: profile.pace,
    });
    // DÉDUPLICATION AUTORITAIRE dans la fenêtre (retest Kevin 29/12,
    // HEAD afac979 : répétitions 2-4x des 2 premières minutes). Deux
    // causes prouvées ici : (1) seuls les 3 textes précédents étaient
    // comparés, au seuil quasi-identique — les variantes reformulées
    // du même passage survivaient ; (2) un segment chevauchant était
    // DÉCALÉ après le précédent (start = max(fin précédente, début
    // réel)), fabriquant des répliques séquentielles répétées qui
    // couvraient le temps suivant et créaient le retard. Règle : un
    // segment n'existe qu'à son horodatage réel ; même passage
    // reformulé à proximité temporelle = rejeté, jamais décalé.
    const duplicate = out.some(
      (r) =>
        rawStart - r.startSec < 45 &&
        rawStart - r.endSec < 30 &&
        rawStart >= r.startSec - 2.5 &&
        isReformulatedDuplicate(r.text, text)
    );
    if (duplicate) continue;
    const prev = out[out.length - 1];
    if (prev && rawStart < prev.endSec - 0.5) {
      const overlap = prev.endSec - rawStart;
      const shorter = Math.min(
        prev.endSec - prev.startSec,
        (typeof s.endSec === "number" ? s.endSec : rawStart + 9) - rawStart
      );
      // Chevauchement franc même intervenant, ou texte reformulé :
      // même passage décrit deux fois, rejeté (jamais sérialisé).
      if (
        overlap / Math.max(1, shorter) > 0.25 &&
        (prev.speakerId === speaker.id ||
          isReformulatedDuplicate(prev.text, text, 0.5))
      ) {
        continue;
      }
      // Interruption réelle d'un autre intervenant, texte distinct :
      // conservée à son horodatage réel, fin du précédent bornée.
      prev.endSec = Math.max(prev.startSec + 0.5, rawStart);
    }
    const start = rawStart;
    if (start >= chunkEndSec - 0.5) break;

    const nextStart =
      i + 1 < sorted.length && typeof sorted[i + 1]?.startSec === "number"
        ? Math.round((sorted[i + 1].startSec as number) * 10) / 10
        : undefined;

    let end =
      typeof s.endSec === "number" && s.endSec > start + 1
        ? Math.round(s.endSec * 10) / 10
        : Math.min(chunkEndSec, start + 9);

    if (nextStart !== undefined && end > nextStart && nextStart > start + 1.2) {
      end = nextStart;
    }
    if (end > chunkEndSec) end = chunkEndSec;
    if (end <= start + 1) continue;

    out.push({
      startSec: start,
      endSec: end,
      text,
      gender: speaker.gender,
      ageGroup: speaker.ageGroup,
      speakerId: speaker.id,
      tone: speaker.tone,
      pace: speaker.pace,
    });
  }

  // Fusionne les répliques trop courtes adjacentes (MÊME intervenant uniquement —
  // jamais deux personnes différentes, même de même sexe/âge — pause < 0,6 s,
  // total <= 16 s) : des phrases plus longues sonnent plus humaines au TTS.
  const merged: DubSegment[] = [];
  for (const seg of out) {
    const prev = merged[merged.length - 1];
    const gap = prev ? seg.startSec - prev.endSec : Number.POSITIVE_INFINITY;
    const combined = prev ? seg.endSec - prev.startSec : 0;
    if (
      prev &&
      prev.speakerId === seg.speakerId &&
      gap >= 0 &&
      gap < 0.6 &&
      combined <= 16 &&
      seg.endSec - seg.startSec < 6
    ) {
      prev.endSec = seg.endSec;
      prev.text = `${prev.text.replace(/[\s.]+$/, "")}, ${seg.text.charAt(0).toLowerCase()}${seg.text.slice(1)}`;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * POST /api/dubbing/script
 * Analyse ultra-précise des prises de parole ET des silences par tranche de 2 minutes :
 * - Respecte exactement quand la personne commence à parler (startSec) et s'arrête (endSec)
 * - Laisse des trous silencieux réels lors des pauses, intros musicales ou transitions
 * - Calibre le nombre de mots exactement à la durée de chaque prise de parole (2,4 mots/sec).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    videoId?: string;
    title?: string;
    durationLabel?: string;
    targetLang?: string;
    chunkStartSec?: number;
    chunkEndSec?: number;
    /** Fenêtre courte de démarrage : le début doit être analysé en priorité. */
    focusStart?: boolean;
    speakerProfile?: SpeakerProfile;
    speakers?: Speaker[];
  };

  const videoId = String(body.videoId ?? "").trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return NextResponse.json({ error: "invalid_video_id" }, { status: 400 });
  }

  const targetLang = (body.targetLang || "fr").toLowerCase().slice(0, 2);
  const langName = LANG_NAMES[targetLang] ?? "Français";
  const youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const totalDurationSec = parseDurationLabelToSec(body.durationLabel);

  const chunkStartSec = Math.max(0, Math.round(body.chunkStartSec ?? 0));
  // Fenêtre courte de démarrage autorisée (30 s côté client) : l'ancien
  // minimum de 20 s n'était pas le blocage, mais demander 0-120 s au
  // modèle qui reçoit la vidéo entière lui faisait sauter le début.
  const chunkEndSec = Math.min(
    totalDurationSec,
    Math.max(chunkStartSec + 10, Math.round(body.chunkEndSec ?? Math.min(totalDurationSec, 120)))
  );
  const focusStart = Boolean(body.focusStart) || chunkEndSec - chunkStartSec <= 45;
  const isFirstChunk = chunkStartSec === 0 && !body.speakerProfile;
  // Registre des intervenants : repris du client (tranches précédentes) pour
  // garder la même voix à chaque personne sur toute la vidéo, même longue.
  const registry: Speaker[] = normalizeSpeakers(
    body.speakers ?? body.speakerProfile?.speakers
  );
  const initialRegistryLength = registry.length;

  const system = `Tu es un ingénieur de synchronisation et doublage cinéma pour Viraltor.
Écoute AVEC PRÉCISION l'audio de cette vidéo YouTube uniquement entre ${fmtSec(chunkStartSec)} (${chunkStartSec}s) et ${fmtSec(chunkEndSec)} (${chunkEndSec}s).
${
  isFirstChunk
    ? `1. Identifie "speakerProfile" :
   - "primaryGender": "male" ou "female"
   - "ageGroup": "child" (<14 ans), "young_adult" (15-28 ans), "adult" (29-58 ans), ou "senior" (59+ ans)
   - "multiSpeaker": true/false
   - "tone": ton court en anglais
   - "pace": "calm" | "normal" | "energetic"`
    : ""
}
DIARISATION (plusieurs intervenants) :
- Identifie CHAQUE voix distincte : sexe apparent, tranche d'âge/maturité (enfant, jeune adulte, adulte, senior), ton et rythme propres à la personne.
- Attribue à chaque intervenant un identifiant stable "S1", "S2", "S3"… dans l'ordre d'apparition. La voix off / le narrateur est un intervenant à part entière.
${describeRegistryForPrompt(registry)}
- Si une voix déjà identifiée réapparaît (même après plusieurs minutes), réutilise EXACTEMENT son identifiant. Une nouvelle voix reçoit le prochain identifiant libre.
- Coupe le segment à chaque changement d'intervenant, même pour une réplique courte (question/réponse, interruption) : ne mélange JAMAIS deux personnes dans un même segment. En cas de chevauchement bref, attribue le segment à la voix dominante.
- DÉBAT / PLUSIEURS PARTICIPANTS : compte les voix distinctes avec soin. Deux personnes du même sexe et du même âge mais de timbre différent sont DEUX intervenants (ids différents). Ne réutilise JAMAIS l'id d'une personne pour une autre, et crée un nouvel id dès qu'une voix nouvelle parle, même brièvement. Sous-estimer le nombre de voix est une erreur grave.
- Chaque segment porte "speakerId", "gender", "ageGroup", "tone" (court, en anglais) et "pace" de SON intervenant.
2. Génère "segments" : les VRAIES prises de parole de la personne entre ${chunkStartSec}s et ${chunkEndSec}s (répliques de 8 à 16 secondes de préférence, phrases complètes) traduites en ${langName} parlé 100 % naturel, comme un vrai doublage professionnel : contractions naturelles, ponctuation expressive (virgules pour respirer, points pour marquer les idées), aucun style télégraphique. Garde l'orthographe d'origine des marques et noms propres. Écris les nombres et prix comme ils se prononcent.
FIDÉLITÉ STRICTE (prioritaire sur la couverture) :
- Traduis UNIQUEMENT les paroles réellement entendues, mot pour mot dans l'esprit. INTERDIT d'inventer, compléter, résumer ou ajouter une phrase de remplissage (« dans cette partie, il explique… », « continuons la vidéo »…) qui n'a pas été prononcée.
- Passage inaudible, couvert par la musique ou incompréhensible : OMETS le segment (silence) plutôt que d'inventer.
- Si la tranche ne contient AUCUNE parole humaine (musique seule, bruit, applaudissements, silence) : réponds "noSpeech": true, "segments": [] et "speakers": [] — n'invente ni intervenant ni réplique.
RÈGLES CRITIQUES DE RYTHME ET DE SILENCE :
- Les timecodes sont ABSOLUS dans la vidéo complète (décalage ${chunkStartSec}s inclus) : une parole au début de la fenêtre a startSec proche de ${chunkStartSec}, jamais 0 si la fenêtre ne commence pas à 0.
- "startSec" = la seconde EXACTE où la personne commence sa phrase dans la vidéo originale (au dixième près, ex. 3.5).
- "endSec" = la seconde EXACTE où la personne s'arrête de parler ou fait une pause (ex. 11.2).
- S'il y a une intro musicale, une transition ou un silence dans la vidéo originale, NE METS AUCUN SEGMENT pendant ce silence : laisse un trou réel entre endSec du segment N et startSec du segment N+1 !
- Calibre STRICTEMENT la longueur de chaque texte à la durée (endSec - startSec) : environ 2,3 mots par seconde (ex. 8 secondes = ~18 mots max) pour que la voix doublée démarre ET s'arrête pile en même temps que l'orateur.
- ZÉRO répétition d'une phrase entre deux segments.
- COUVERTURE COMPLÈTE : couvre TOUTES les prises de parole de la tranche, y compris la toute première phrase dès ${chunkStartSec}s (même courte, même pendant une intro) et les répliques courtes de dialogue. Ne saute aucune parole audible : un trou sans segment = original non doublé entendu par l'utilisateur.
- Aucun segment ne doit en chevaucher un autre : un seul segment par passage de parole, timecodes strictement croissants.
Réponds STRICTEMENT en JSON valide :
{"noSpeech":false,"speakerProfile":{"primaryGender":"male","ageGroup":"adult","multiSpeaker":false,"tone":"warm","pace":"normal"},"speakers":[{"id":"S1","gender":"male","ageGroup":"adult","tone":"warm","pace":"normal","role":"presenter"}],"segments":[{"startSec":${chunkStartSec},"endSec":${Math.min(
    chunkEndSec,
    chunkStartSec + 9
  )},"speakerId":"S1","gender":"male","ageGroup":"adult","tone":"warm","pace":"normal","text":"..."}]}`;

  const validAge = (v?: string): AgeGroup =>
    v === "child" || v === "young_adult" || v === "adult" || v === "senior" ? v : "adult";

  let profile: SpeakerProfile = body.speakerProfile ?? {
    primaryGender: "male",
    ageGroup: "adult",
    multiSpeaker: false,
    tone: "warm and natural",
    pace: "normal",
  };

  let lastFailure: ViraltorAIFailure | null = null;
  // Meilleur résultat tranche 0 avec trou de début : si la seconde
  // analyse ciblée échoue ou fait pire, on renvoie celui-ci avec le
  // trou explicite plutôt que rien (le client décidera honnêtement).
  let bestStartHole: { segments: DubSegment[]; profile: SpeakerProfile } | null =
    null;
  for (let attempt = 0; attempt < 2; attempt++) {
    // Seconde analyse RÉELLEMENT différente : l'ancien retry renvoyait
    // exactement le même prompt à température 0,05, donc le même trou
    // de début, systématiquement. Et 2 x 45 s dépassait maxDuration=60 :
    // la fonction était tuée avant la fin du second essai. Timeouts
    // bornés pour tenir dans la route (25+25 s en fenêtre courte).
    const targetedRetry = attempt === 1 && (focusStart || bestStartHole);
    const { result: ai, failure } = await callViraltorAIWithStatus({
      system: targetedRetry
        ? `${system}
ANALYSE CIBLÉE DU DÉBUT (second essai, le premier a sauté le début) :
- Écoute seconde par seconde depuis ${chunkStartSec}s. La première parole audible DOIT ouvrir le premier segment, avec son startSec réel (souvent avant ${chunkStartSec + 10}s).
- Énumère TOUTES les répliques de la fenêtre dans l'ordre, même très courtes ("merci", une question, un nom) : aucun résumé, aucun saut vers un passage plus tardif.
- Si tu ne peux pas dater une réplique du début, donne quand même son texte avec le startSec le plus proche entendu plutôt que de l'omettre.`
        : system,
      prompt: targetedRetry
        ? `Début uniquement : transcris et traduis en ${langName} chaque parole entendue entre ${fmtSec(chunkStartSec)} et ${fmtSec(chunkEndSec)}, en commençant par la toute première phrase. Ne commence pas après ${chunkStartSec + 10}s s'il y a de la parole avant.`
        : `Synchronise et traduis en ${langName} les vraies prises de parole (avec leurs pauses/silences exacts) entre ${fmtSec(
            chunkStartSec
          )} et ${fmtSec(chunkEndSec)} de "${body.title || ""}".`,
      youtubeUrl,
      videoClip: { startSec: chunkStartSec, endSec: chunkEndSec },
      jsonMode: true,
      temperature: targetedRetry ? 0.2 : 0.05,
      // Dimensionnés à la fenêtre réelle : tête 30 s = 1600 tokens
      // suffisent ; fenêtre plus large = budget proportionnel, jamais
      // JSON tronqué. Timeouts tenant dans maxDuration=60 s.
      maxTokens: Math.min(
        3200,
        Math.max(1600, Math.round((chunkEndSec - chunkStartSec) * 55))
      ),
      timeoutMs: focusStart ? 25000 : attempt === 0 ? 35000 : 18000,
      requireWatchedVideo: true,
    });

    if (ai?.text) {
      try {
        const cleaned = ai.text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        const parsed = JSON.parse(cleaned) as {
          noSpeech?: boolean;
          speakerProfile?: Partial<SpeakerProfile>;
          speakers?: Speaker[];
          segments?: Array<Partial<DubSegment> & { role?: string }>;
        };
        // Intervenants déclarés par le modèle : fusionnés au registre connu
        // (les ids déjà connus gardent leur profil d'origine = voix stable).
        for (const declared of normalizeSpeakers(parsed.speakers)) {
          if (!registry.some((s) => s.id === declared.id) && registry.length < 12) {
            registry.push(declared);
          }
        }
        if (isFirstChunk && parsed.speakerProfile) {
          profile = {
            primaryGender: parsed.speakerProfile.primaryGender === "female" ? "female" : "male",
            ageGroup: validAge(parsed.speakerProfile.ageGroup),
            multiSpeaker: Boolean(parsed.speakerProfile.multiSpeaker),
            tone: parsed.speakerProfile.tone || "warm and natural",
            pace:
              parsed.speakerProfile.pace === "calm" || parsed.speakerProfile.pace === "energetic"
                ? parsed.speakerProfile.pace
                : "normal",
          };
        }
        const rawSegments = parsed.segments ?? [];
        const segments = sanitizeSpeechAlignedSegments(
          rawSegments,
          chunkStartSec,
          chunkEndSec,
          profile,
          registry
        );
        // noSpeech STRICT (retest Kevin 29/12, départ 1:03, tranche
        // 2/5, aucun segment puis faux « Aucune parole détectée ») :
        // seulement si le modèle a réellement regardé/écouté la vidéo,
        // déclare explicitement aucune parole, ne renvoie ni segment
        // ni intervenant, ET le confirme au second essai. Un échec
        // quota/réseau/analyse, un repli aveugle, un JSON illisible ou
        // des segments tous filtrés (génériques/timing) ne deviennent
        // JAMAIS noSpeech : ils remontent en échec honnête ci-dessous.
        const declaredNoSpeech =
          ai.watchedVideo &&
          parsed.noSpeech === true &&
          rawSegments.length === 0 &&
          (parsed.speakers ?? []).length === 0 &&
          segments.length === 0;
        if (declaredNoSpeech && attempt === 1) {
          return NextResponse.json({
            totalDurationSec,
            chunkStartSec,
            chunkEndSec,
            noSpeech: true,
            speakerProfile: {
              ...profile,
              speakers: registry.slice(0, initialRegistryLength),
            },
            speakers: registry.slice(0, initialRegistryLength),
            segments: [],
          });
        }
        if (segments.length > 0) {
          profile = {
            ...profile,
            multiSpeaker: profile.multiSpeaker || registry.length > 1,
            speakers: registry,
          };
          // Tranche 0 sans segments du début (Kevin cd2cfb1 : trou
          // 75 s, anglais seul, FR ~3:26) : le modèle a sauté le
          // début. Seconde analyse CIBLÉE de la tranche 0 avant de
          // rendre un script troué ; jamais de retry si quota.
          const startHoleSec = segments[0].startSec - chunkStartSec;
          if ((chunkStartSec === 0 || focusStart) && startHoleSec > 10 && attempt === 0) {
            bestStartHole = { segments, profile };
            continue;
          }
          const useSegments =
            bestStartHole &&
            segments[0].startSec > bestStartHole.segments[0].startSec
              ? bestStartHole.segments
              : segments;
          return NextResponse.json({
            totalDurationSec,
            chunkStartSec,
            chunkEndSec,
            noSpeech: false,
            startHoleSec: Math.max(
              0,
              useSegments[0].startSec - chunkStartSec
            ),
            coverage:
              Math.round(
                (useSegments.reduce((acc, seg) => acc + (seg.endSec - seg.startSec), 0) /
                  Math.max(1, chunkEndSec - chunkStartSec)) *
                  100
              ) / 100,
            speakerProfile: profile,
            speakers: registry,
            segments: useSegments,
          });
        }
        if (segments.length === 0 && !declaredNoSpeech && attempt === 1) {
          // Analyse aboutie mais inexploitable (segments filtrés ou
          // vides sans déclaration noSpeech) : échec d'analyse honnête,
          // jamais converti en « aucune parole ».
          lastFailure = "unavailable";
          break;
        }
      } catch {
        // JSON illisible : retry, puis échec honnête — pas noSpeech.
        if (attempt === 1) lastFailure = "unavailable";
      }
    }
    if (failure) lastFailure = failure;
    // Quota journalier PROUVÉ ou permission : un second essai
    // immédiat donnerait le même refus. Une limite par minute, elle,
    // peut passer au second essai après la pause ci-dessous.
    if (failure === "quota_daily" || failure === "permission") break;
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  if (bestStartHole) {
    // Seconde analyse tranche 0 échouée : rendre le premier résultat
    // avec son trou de début explicite, le client ne activera pas
    // dans l'anglais seul et affichera le message honnête.
    return NextResponse.json({
      totalDurationSec,
      chunkStartSec,
      chunkEndSec,
      noSpeech: false,
      startHoleSec: Math.max(
        0,
        bestStartHole.segments[0].startSec - chunkStartSec
      ),
      speakerProfile: bestStartHole.profile,
      speakers: registry,
      segments: bestStartHole.segments,
    });
  }

  return NextResponse.json(
    {
      error: lastFailure === "quota_daily" ? "quota_exceeded" : lastFailure === "rate_limit_minute" ? "rate_limited" : lastFailure === "permission" ? "provider_permission" : "dubbing_chunk_failed",
      reason: lastFailure ?? "unavailable",
      totalDurationSec,
      chunkStartSec,
      chunkEndSec,
      speakerProfile: { ...profile, speakers: registry },
      speakers: registry,
      segments: [],
    },
    { status: lastFailure === "quota_daily" || lastFailure === "rate_limit_minute" ? 429 : lastFailure === "permission" ? 403 : 502 }
  );
}
