/**
 * Registre des intervenants (diarisation) pour le doublage Viraltor.
 *
 * Objectif : la qualité tient quelle que soit la complexité de la vidéo —
 * un seul intervenant, vidéo longue, ou dialogue entre plusieurs personnes
 * de sexes et d'âges/maturités différents (ex. une femme et un homme,
 * un enfant et un adulte, un intervenant qui réapparaît 10 minutes plus tard).
 *
 * Chaque intervenant reçoit un identifiant stable (S1, S2, …) valable sur
 * toute la vidéo : le registre est transmis d'une tranche de script (2 min)
 * à l'autre, et chaque segment référence son intervenant. La voix TTS est
 * ensuite attribuée de façon déterministe par intervenant : deux personnes
 * du même sexe et de la même tranche d'âge reçoivent des variantes de voix
 * différentes quand le catalogue le permet.
 */

export type AgeGroup = "child" | "young_adult" | "adult" | "senior";
export type Gender = "male" | "female";
export type Pace = "calm" | "normal" | "energetic";

export type Speaker = {
  /** Identifiant stable sur toute la vidéo : "S1", "S2", … */
  id: string;
  gender: Gender;
  ageGroup: AgeGroup;
  /** Ton court en anglais, ex. "warm", "deep and calm", "bright and playful". */
  tone: string;
  pace: Pace;
  /** Rôle détecté : présentateur, invité, voix off/narrateur… (optionnel). */
  role?: string;
};

/** Plafond du registre : au-delà, on réutilise la voix la plus proche. */
export const MAX_SPEAKERS = 12;

const AGE_GROUPS: AgeGroup[] = ["child", "young_adult", "adult", "senior"];

export function validAgeGroup(v: unknown, fallback: AgeGroup = "adult"): AgeGroup {
  return AGE_GROUPS.includes(v as AgeGroup) ? (v as AgeGroup) : fallback;
}

export function validGender(v: unknown, fallback: Gender = "male"): Gender {
  return v === "female" || v === "male" ? v : fallback;
}

export function validPace(v: unknown, fallback: Pace = "normal"): Pace {
  return v === "calm" || v === "energetic" || v === "normal" ? v : fallback;
}

/** Normalise un identifiant d'intervenant renvoyé par le modèle ("s2", "Speaker 2", 2…). */
export function normalizeSpeakerId(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v) && v >= 1) {
    return `S${Math.floor(v)}`;
  }
  if (typeof v !== "string") return null;
  const m = v.trim().match(/(\d{1,2})\s*$/);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 ? `S${n}` : null;
}

/** Nettoie un registre reçu du client ou du modèle (borné, dédupliqué, typé). */
export function normalizeSpeakers(raw: unknown): Speaker[] {
  if (!Array.isArray(raw)) return [];
  const out: Speaker[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const s = item as Partial<Speaker>;
    const id = normalizeSpeakerId(s.id) ?? `S${out.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      gender: validGender(s.gender),
      ageGroup: validAgeGroup(s.ageGroup),
      tone: typeof s.tone === "string" && s.tone.trim() ? s.tone.trim().slice(0, 80) : "warm and natural",
      pace: validPace(s.pace),
      ...(typeof s.role === "string" && s.role.trim()
        ? { role: s.role.trim().slice(0, 40) }
        : {}),
    });
    if (out.length >= MAX_SPEAKERS) break;
  }
  return out;
}

function nextSpeakerId(registry: Speaker[]): string {
  let n = 1;
  const used = new Set(registry.map((s) => s.id));
  while (used.has(`S${n}`)) n += 1;
  return `S${n}`;
}

/** Intervenant le plus proche (même sexe+âge, sinon même sexe, sinon le premier). */
export function closestSpeaker(
  registry: Speaker[],
  gender: Gender,
  ageGroup: AgeGroup
): Speaker | null {
  if (registry.length === 0) return null;
  return (
    registry.find((s) => s.gender === gender && s.ageGroup === ageGroup) ??
    registry.find((s) => s.gender === gender) ??
    registry[0]
  );
}

export type SegmentSpeakerHints = {
  speakerId?: unknown;
  gender?: unknown;
  ageGroup?: unknown;
  tone?: unknown;
  pace?: unknown;
  role?: unknown;
};

/**
 * Résout l'intervenant d'un segment et met à jour le registre (muté en place,
 * puis renvoyé au client pour la tranche suivante) :
 * - id connu → réutilisé tel quel (cohérence sur toute la vidéo) ;
 * - id nouveau ou absent mais sexe/âge différents de tous les connus →
 *   nouvel intervenant ajouté au registre (dans la limite MAX_SPEAKERS) ;
 * - registre plein → intervenant le plus proche ;
 * - aucun indice → premier intervenant, ou création depuis le profil global.
 */
export function resolveSegmentSpeaker(
  hints: SegmentSpeakerHints,
  registry: Speaker[],
  fallback: { gender: Gender; ageGroup: AgeGroup; tone: string; pace: Pace }
): Speaker {
  const gender = validGender(hints.gender, fallback.gender);
  const ageGroup = validAgeGroup(hints.ageGroup, fallback.ageGroup);
  const wantedId = normalizeSpeakerId(hints.speakerId);

  if (wantedId) {
    const known = registry.find((s) => s.id === wantedId);
    if (known) return known;
    if (registry.length < MAX_SPEAKERS) {
      const created: Speaker = {
        id: wantedId,
        gender,
        ageGroup,
        tone:
          typeof hints.tone === "string" && hints.tone.trim()
            ? hints.tone.trim().slice(0, 80)
            : fallback.tone,
        pace: validPace(hints.pace, fallback.pace),
        ...(typeof hints.role === "string" && hints.role.trim()
          ? { role: hints.role.trim().slice(0, 40) }
          : {}),
      };
      registry.push(created);
      return created;
    }
    return closestSpeaker(registry, gender, ageGroup) as Speaker;
  }

  // Sans id : si le sexe/âge ne correspond à aucun intervenant connu, c'est
  // probablement une nouvelle personne (ex. la femme qui répond à l'homme).
  const exact = registry.find((s) => s.gender === gender && s.ageGroup === ageGroup);
  if (exact) return exact;
  if (registry.length < MAX_SPEAKERS) {
    const created: Speaker = {
      id: nextSpeakerId(registry),
      gender,
      ageGroup,
      tone:
        typeof hints.tone === "string" && hints.tone.trim()
          ? hints.tone.trim().slice(0, 80)
          : fallback.tone,
      pace: validPace(hints.pace, fallback.pace),
    };
    registry.push(created);
    return created;
  }
  return closestSpeaker(registry, gender, ageGroup) as Speaker;
}

/**
 * Variante de voix d'un intervenant : son rang parmi les intervenants du
 * même sexe et de la même tranche d'âge (0, 1, 2…). Deux hommes adultes
 * obtiennent ainsi des voix différentes, de façon stable sur toute la vidéo.
 */
export function voiceVariantFor(speaker: Speaker, registry: Speaker[]): number {
  let variant = 0;
  for (const s of registry) {
    if (s.id === speaker.id) return variant;
    if (s.gender === speaker.gender && s.ageGroup === speaker.ageGroup) variant += 1;
  }
  return variant;
}

/** Description compacte du registre pour le prompt de la tranche suivante. */
export function describeRegistryForPrompt(registry: Speaker[]): string {
  if (registry.length === 0) return "";
  const lines = registry.map(
    (s) =>
      `- ${s.id} : ${s.gender === "female" ? "femme" : "homme"}, ${s.ageGroup}, ton "${s.tone}", rythme ${s.pace}${s.role ? `, rôle ${s.role}` : ""}`
  );
  return `Intervenants déjà identifiés dans les tranches précédentes (RÉUTILISE le même identifiant quand la même voix réapparaît, même après plusieurs minutes) :\n${lines.join("\n")}`;
}

/**
 * Étend un registre d'intervenants déjà établi pour la même vidéo
 * (ex. détecté en doublage FR, réutilisé en ES) SANS le figer :
 * - un identifiant connu garde son identité (même voix d'une langue à
 *   l'autre, fini le 6 voix FR devenues 8 voix ES par redétection) ;
 * - un identifiant NOUVEAU est ajouté au registre (retest live : badge
 *   « 2 voix » pour un débat 1 contre 20 — le verrouillage figeait un
 *   compte faux et empêchait de découvrir les autres intervenants) ;
 * - registre plein (MAX_SPEAKERS) : rattachement au plus proche.
 * Renvoie les segments (inchangés sauf rattachement) et le registre étendu.
 */
export function extendRegistryWithSegments<
  T extends { speakerId?: string; gender?: Gender; ageGroup?: AgeGroup; tone?: string; pace?: Pace }
>(segments: T[], registry: Speaker[]): { segments: T[]; registry: Speaker[] } {
  const extended = [...registry];
  const known = new Set(extended.map((s) => s.id));
  const out = segments.map((seg) => {
    const id = normalizeSpeakerId(seg.speakerId);
    if (id && known.has(id)) return seg;
    if (id && extended.length < MAX_SPEAKERS) {
      extended.push({
        id,
        gender: validGender(seg.gender),
        ageGroup: validAgeGroup(seg.ageGroup),
        tone: typeof seg.tone === "string" && seg.tone.trim() ? seg.tone.trim().slice(0, 80) : "warm and natural",
        pace: validPace(seg.pace),
      });
      known.add(id);
      return seg;
    }
    if (extended.length === 0) return seg;
    const closest = closestSpeaker(extended, validGender(seg.gender), validAgeGroup(seg.ageGroup));
    return closest ? { ...seg, speakerId: closest.id } : seg;
  });
  return { segments: out, registry: extended };
}

/** Fusionne des intervenants déclarés dans un registre (nouveaux ids ajoutés). */
export function mergeSpeakers(registry: Speaker[], declared: Speaker[]): Speaker[] {
  const out = [...registry];
  const known = new Set(out.map((s) => s.id));
  for (const sp of declared) {
    if (!known.has(sp.id) && out.length < MAX_SPEAKERS) {
      out.push(sp);
      known.add(sp.id);
    }
  }
  return out;
}

/**
 * Ancien verrouillage strict, conservé pour compatibilité : préférez
 * extendRegistryWithSegments, qui stabilise sans figer le compte.
 */
export function lockSegmentsToRegistry<
  T extends { speakerId?: string; gender?: Gender; ageGroup?: AgeGroup }
>(segments: T[], registry: Speaker[]): T[] {
  if (registry.length === 0) return segments;
  const known = new Set(registry.map((s) => s.id));
  return segments.map((seg) => {
    if (seg.speakerId && known.has(seg.speakerId)) return seg;
    const closest = closestSpeaker(
      registry,
      validGender(seg.gender),
      validAgeGroup(seg.ageGroup)
    );
    return closest ? { ...seg, speakerId: closest.id } : seg;
  });
}
