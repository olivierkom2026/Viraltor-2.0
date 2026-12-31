"use client";

import { useEffect, useRef, useState } from "react";
import {
  X,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  Volume2,
  VolumeX,
  Square,
  Sparkles,
  Flame,
  ThumbsUp,
  MessageSquare,
  Calendar,
  Loader2,
  CheckCircle2,
  Crown,
  Languages,
  Send,
  BookOpen,
  Eye,
  Mic,
  Headphones,
  Play,
  Download,
} from "lucide-react";
import type { ViraltorVideoResult } from "@/lib/viraltor/types";
import { getDict } from "@/lib/viraltor/i18n";
import {
  dedupeRepeatedPhrases,
  filterAdjacentDuplicates,
  filterGenericSegments,
  isGenericDubText,
  isRepeatedSpokenText,
  sentenceFingerprints,
  textFingerprint,
  type SpokenEntry,
} from "@/lib/viraltor/voice-text";
import {
  coherentDubCounters,
  contiguousReadySpanSec,
  dubBufferTargetSec,
  dubDifficulty,
  dubVoiceRate,
  dubWorkProgressPct,
  nextUnplayedSegment,
  cleanCachedDubSegments,
  dubAudioCacheKey,
  dubLangFromCacheKey,
  dubSegmentsCacheKey,
  playedSegmentKey,
  prioritizeSegmentIndexes,
  replaceChunkSegments,
  segmentKey,
  startCoverageHoleSec,
} from "@/lib/viraltor/dub-playback";
import { extendRegistryWithSegments, mergeSpeakers } from "@/lib/viraltor/speakers";
import {
  dubExportFilename,
  encodeWavPcm16,
  exportPlaybackRate,
  planDubExport,
} from "@/lib/viraltor/dub-export";

type StudyGuide = {
  keyTakeaways: string[];
  actionSteps: string[];
  voiceScript: string;
  provider?: string;
  watchedVideo?: boolean;
};

type ChatEntry = {
  q: string;
  a: string;
  provider?: string;
  watchedVideo?: boolean;
};

type AgeGroup = "child" | "young_adult" | "adult" | "senior";

type DubSegment = {
  startSec: number;
  endSec: number;
  text: string;
  gender: "male" | "female";
  ageGroup?: AgeGroup;
  tone?: string;
  /** Intervenant stable sur toute la vidéo ("S1", "S2", …) — diarisation. */
  speakerId?: string;
  pace?: "calm" | "normal" | "energetic";
};

type DubSpeaker = {
  id: string;
  gender: "male" | "female";
  ageGroup: AgeGroup;
  tone: string;
  pace: "calm" | "normal" | "energetic";
  role?: string;
};

/** Rang de l'intervenant parmi ceux du même sexe/âge → voix distincte et stable. */
function voiceVariantForSegment(
  seg: DubSegment,
  speakers: DubSpeaker[] | undefined
): number {
  if (!seg.speakerId || !speakers || speakers.length === 0) return 0;
  const me = speakers.find((sp) => sp.id === seg.speakerId);
  if (!me) return 0;
  let variant = 0;
  for (const sp of speakers) {
    if (sp.id === me.id) return variant;
    if (sp.gender === me.gender && sp.ageGroup === me.ageGroup) variant += 1;
  }
  return variant;
}

type SpeakerProfile = {
  primaryGender: "male" | "female";
  ageGroup?: AgeGroup;
  multiSpeaker: boolean;
  tone: string;
  pace: "calm" | "normal" | "energetic";
  speakers?: DubSpeaker[];
};

type YTPlayerInstance = {
  mute: () => void;
  unMute: () => void;
  isMuted?: () => boolean;
  getCurrentTime: () => number;
  getDuration?: () => number;
  getPlayerState: () => number;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume?: (volume: number) => void;
  getVolume?: () => number;
  loadModule?: (module: string) => void;
  setOption?: (module: string, option: string, value: unknown) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  destroy: () => void;
};

const SPEECH_LOCALE: Record<string, string> = {
  fr: "fr-FR",
  en: "en-US",
  es: "es-ES",
  pt: "pt-BR",
  de: "de-DE",
  it: "it-IT",
  ar: "ar-SA",
  hi: "hi-IN",
  zh: "zh-CN",
  ja: "ja-JP",
  ko: "ko-KR",
  tr: "tr-TR",
};

const PLAYER_LANGS = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "pt", label: "Português" },
  { code: "de", label: "Deutsch" },
  { code: "it", label: "Italiano" },
  { code: "ar", label: "العربية" },
  { code: "hi", label: "हिन्दी" },
  { code: "zh", label: "中文" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "tr", label: "Türkçe" },
];

/** Convertit "02:15" ou "1:02:15" en secondes */
function parseTimestampToSeconds(ts: string): number {
  const parts = ts.split(":").map((n) => Number(n));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

/** Affiche le texte Gemini en transformant chaque horodatage [MM:SS] en bouton cliquable ▶ MM:SS */
function FormattedGeminiAnswer({
  text,
  onSeek,
}: {
  text: string;
  onSeek: (sec: number) => void;
}) {
  const regex = /(\[?\b\d{1,2}:\d{2}(?::\d{2})?\b\]?)/g;
  const parts = text.split(regex);

  return (
    <div className="whitespace-pre-line leading-relaxed">
      {parts.map((part, idx) => {
        const clean = part.replace(/^\[|\]$/g, "");
        if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(clean)) {
          const sec = parseTimestampToSeconds(clean);
          return (
            <button
              key={idx}
              type="button"
              onClick={() => onSeek(sec)}
              className="mx-0.5 inline-flex items-center gap-0.5 rounded-md bg-[#2563EB]/12 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#2563EB] transition-colors hover:bg-[#2563EB] hover:text-white dark:bg-[#38BDF8]/15 dark:text-[#38BDF8] dark:hover:bg-[#38BDF8] dark:hover:text-slate-950"
              title={`Aller à ${clean}`}
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              {clean}
            </button>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </div>
  );
}

export function VideoWorkspaceModal({
  video,
  targetLang,
  uiLang,
  query,
  isSaved,
  enableAiChat = true,
  onToggleSave,
  onLanguageChange,
  onClose,
}: {
  video: ViraltorVideoResult;
  targetLang: string;
  uiLang?: string;
  query: string;
  isSaved: boolean;
  enableAiChat?: boolean;
  onToggleSave: () => void;
  onLanguageChange?: (lang: string) => void;
  onClose: () => void;
}) {
  // Langue interface / fiche / chat (suit la recherche) — distincte de la langue de doublage
  const [activeLang, setActiveLang] = useState(uiLang ?? targetLang);
  const t = getDict(activeLang);
  // Langue de doublage uniquement : la changer ne touche ni l'interface, ni le lecteur, ni la position
  const [dubLang, setDubLang] = useState(targetLang);
  const dubLangRef = useRef(targetLang);
  const segmentsByLangRef = useRef<
    Map<string, { segments: DubSegment[]; profile: SpeakerProfile | null; complete?: boolean }>
  >(new Map());
  // Registre d'intervenants PARTAGÉ entre langues pour la même vidéo :
  // détecté une fois, réutilisé tel quel (même nombre de voix FR/ES/…).
  const sharedProfileRef = useRef<SpeakerProfile | null>(null);
  const [activeTab, setActiveTab] = useState<"gemini" | "study">("study");
  const [study, setStudy] = useState<StudyGuide | null>(null);
  const [loadingStudy, setLoadingStudy] = useState(true);
  const [speaking, setSpeaking] = useState(false);

  // === STUDIO DE DOUBLAGE IA SYNCHRONISÉ (MUTE 100 % + VOIX HD HOMME/FEMME + PROGRESSION) ===
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const [dubActive, setDubActive] = useState(false);
  const [dubLoading, setDubLoading] = useState(false);
  const [dubPreparingMore, setDubPreparingMore] = useState(false);
  // Ducking : volume de l'original sous la voix doublée (0-100) + volume de la voix
  const [origVolume, setOrigVolume] = useState(12);
  const [dubVolume, setDubVolume] = useState(100);
  const origVolumeRef = useRef(12);
  // L'utilisateur a-t-il bougé le curseur Original lui-même ? Son niveau
  // est alors appliqué au lecteur immédiatement, même avant le lancement
  // du doublage, et réappliqué aux changements d'état du lecteur.
  const origVolumeTouchedRef = useRef(false);
  // Doublage tenté au moins une fois : le niveau EXACT du curseur
  // réappliqué à chaque changement d'état du lecteur, dès la
  // préparation et même après un échec quota. Jamais avant la
  // première demande de doublage.
  const dubVolumeAppliedRef = useRef(false);
  const dubVolumeRef = useRef(100);
  const prevVolumeRef = useRef<number | null>(null);
  const [dubProgress, setDubProgress] = useState(0);
  const [dubStatusText, setDubStatusText] = useState("");
  const [dubError, setDubError] = useState<string | null>(null);
  // Langue du message d'erreur de doublage = langue de DOUBLAGE
  // choisie, pas langue d'interface (retest 28/12 : doublage ES,
  // message quota resté en FR et bouton « Réessayer » au lieu de
  // « Reintentar »). Libellés dans les 12 langues (i18n).
  const [dubErrorLang, setDubErrorLang] = useState<string | null>(null);
  const [exportingDub, setExportingDub] = useState(false);
  const [exportDubMsg, setExportDubMsg] = useState<string | null>(null);
  const [speakerProfile, setSpeakerProfile] = useState<SpeakerProfile | null>(null);
  const [dubSegments, setDubSegments] = useState<DubSegment[]>([]);
  const [currentCaption, setCurrentCaption] = useState<string>("");
  const currentSegIdxRef = useRef<number>(-1);
  // Identité du segment en cours de lecture : les index bougent quand une
  // tranche fusionne dans la liste ; sans remappage, l'index pointait un
  // autre segment (arrêt/relecture d'un passage déjà prononcé).
  const currentSegKeyRef = useRef<string | null>(null);
  // Segments déjà lus, par identité stable (jamais rejoués) + curseur monotone
  const playedSegsRef = useRef<Set<string>>(new Set());
  const lastPlayedStartRef = useRef<number>(Number.NEGATIVE_INFINITY);
  // Fin de l'intervalle déjà prononcé : curseur monotone en intervalle,
  // un passage décalé/réattribué par une renormalisation n'est jamais rejoué.
  const lastPlayedEndRef = useRef<number>(Number.NEGATIVE_INFINITY);
  const isSwitchingSegRef = useRef<boolean>(false);
  const lastTimeRef = useRef<number>(0);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const calibratedRateRef = useRef<Map<string, number>>(new Map());
  const inflightAudioRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const dubActiveRef = useRef(false);
  const dubAbortRef = useRef(false);
  const dubRunRef = useRef(0);
  // Pause de recalage pendant la préparation (jamais confondue avec une pause utilisateur)
  const bufferingRef = useRef(false);
  // Pause de recalage voix : TTS plus long que sa fenêtre, la vidéo
  // attend la fin de la réplique au lieu de la couper (Kevin 31/12).
  const voiceHoldRef = useRef(false);
  // Fermeture du lecteur : bloque toute voix en attente de génération
  const closedRef = useRef(false);
  const liveAudioRef = useRef<Set<HTMLAudioElement>>(new Set());
  // Mode doublage (préparation OU lecture) : ducking maintenu en continu
  const dubModeRef = useRef(false);
  // Audios TTS en échec : ne bloquent jamais l'activation (segment sauté)
  const failedAudioRef = useRef<Set<string>>(new Set());
  // Dernière raison d'échec API (quota/réseau/indisponible), remontée
  // par les routes doublage : jamais d'échec silencieux sans message
  // (retest 28/12 : retour au bouton Doubler sans aucune explication).
  // Mécanique commune à toutes les langues, messages traduits (i18n).
  // Taxonomie prouvée (31/12/2026) : seul quota_daily = crédits
  // journaliers épuisés (terminal). rate_limit_minute / permission
  // ont leurs messages propres et ne bloquent pas définitivement.
  type DubFailure =
    | "quota_daily"
    | "rate_limit_minute"
    | "permission"
    | "network"
    | "unavailable";
  const lastDubFailureRef = useRef<DubFailure | null>(null);
  const currentDubFailure = (): DubFailure | null => lastDubFailureRef.current;
  const noteDubFailureReason = (reason: unknown) => {
    if (
      reason === "quota_daily" ||
      reason === "rate_limit_minute" ||
      reason === "permission" ||
      reason === "network" ||
      reason === "unavailable"
    ) {
      lastDubFailureRef.current = reason;
    }
  };
  // Plages de script réellement générées (recalage si la lecture les dépasse)
  const coveredRangesRef = useRef<{ start: number; end: number }[]>([]);
  const dubScriptDoneRef = useRef(false);
  // Position exacte du lancement doublage (ex. 1:03) : un échec relance
  // la vidéo originale, donc Réessayer doit revenir à cette position au
  // lieu de repartir de là où la lecture a dérivé entre-temps.
  const dubStartPosRef = useRef<number | null>(null);
  const lastCaptionRef = useRef("");
  // Répliques déjà prononcées (empreinte + timecode) : garde anti-rejeu
  // à la lecture, indépendante des clés de segment.
  const spokenRef = useRef<SpokenEntry[]>([]);
  // État à restaurer si une bascule de langue échoue : on ne perd ni le
  // doublage en cours, ni la position.
  const switchFallbackRef = useRef<{
    lang: string;
    segments: DubSegment[];
    profile: SpeakerProfile | null;
    position: number;
  } | null>(null);

  function measureAudioDuration(url: string): Promise<number | null> {
    return new Promise((resolve) => {
      const a = new Audio();
      a.preload = "metadata";
      const cleanup = () => {
        a.onloadedmetadata = null;
        a.onerror = null;
      };
      a.onloadedmetadata = () => {
        const d = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : null;
        cleanup();
        resolve(d);
      };
      a.onerror = () => {
        cleanup();
        resolve(null);
      };
      a.src = url;
    });
  }

  // === ASSISTANT GEMINI + ENREGISTREUR VOCAL PRO (MediaRecorder → Gemini Audio API) ===
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribingVoice, setTranscribingVoice] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [qaList, setQaList] = useState<ChatEntry[]>([]);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    dubActiveRef.current = dubActive;
  }, [dubActive]);

  useEffect(() => {
    dubLangRef.current = dubLang;
  }, [dubLang]);

  useEffect(() => {
    origVolumeRef.current = origVolume;
    // Appliqué dès que l'utilisateur bouge le curseur, même avant le
    // lancement du doublage (audit 28/12 : curseur à 0 affiché mais
    // vidéo à pleine voix tant que le doublage n'était pas actif).
    // Jamais appliqué tout seul au montage : le 12 % par défaut ne
    // baisse pas l'original avant que l'utilisateur le demande.
    if (dubModeRef.current || origVolumeTouchedRef.current) applyDucking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origVolume]);

  useEffect(() => {
    dubVolumeRef.current = dubVolume;
    if (audioElRef.current) audioElRef.current.volume = dubVolume / 100;
  }, [dubVolume]);

  /** Baisse l'audio original sous la voix doublée (ducking) au lieu de le couper. */
  function applyDucking() {
    const player = ytPlayerRef.current;
    if (!player) return;
    try {
      // Niveau STRICTEMENT celui du curseur utilisateur : jamais
      // augmenté ni réduit automatiquement par l'outil (règle Olivier).

      const v = Math.min(100, Math.max(0, origVolumeRef.current));
      if (v <= 0) {
        // Curseur à 0 = volume 0 ET mute (audit 28/12 : mute seul
        // laissait le volume précédent, souvent 100 %, redevenir
        // audible si le lecteur désactivait le mute au play).
        player.mute();
        player.setVolume?.(0);
        player.mute();
      } else {
        player.unMute();
        player.setVolume?.(v);
      }
    } catch {
      // ignore
    }
  }

  // Ducking CONTINU (watchdog sur refs, pas sur l'état React) :
  // pendant la préparation comme pendant la lecture, l'original reste
  // EXACTEMENT au niveau du curseur, réappliqué toutes les 250 ms.
  useEffect(() => {
    const iv = setInterval(() => {
      if (closedRef.current) return;
      if (dubModeRef.current) {
        applyDucking();
        if (!dubActiveRef.current) {
          try { ytPlayerRef.current?.pauseVideo(); } catch { /* ignore */ }
        }
      }
    }, 250);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fin interne (erreur, aucune parole) : l'original reste EXACTEMENT au
  // niveau du curseur choisi par l'utilisateur. Aucune restauration
  // autonome vers 100 % — l'outil ne touche jamais au volume tout seul.
  function keepUserVolumeLevel() {
    dubModeRef.current = false;
    prevVolumeRef.current = null;
    const player = ytPlayerRef.current;
    if (!player) return;
    try {
      const v = Math.min(100, Math.max(0, origVolumeRef.current));
      if (v <= 0) {
        player.setVolume?.(0);
        player.mute();
      } else {
        player.unMute();
        player.setVolume?.(v);
      }
    } catch { /* ignore */ }
  }

  useEffect(() => {
    setActiveLang(uiLang ?? targetLang);
  }, [uiLang, targetLang]);

  useEffect(() => {
    setQaList([]);
  }, [video.videoId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [qaList, asking]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  // === Montage du YouTube IFrame API Player ===
  useEffect(() => {
    let destroyed = false;
    const w = window as unknown as {
      YT?: {
        Player?: new (
          el: HTMLElement,
          opts: Record<string, unknown>
        ) => YTPlayerInstance;
      };
      onYouTubeIframeAPIReady?: () => void;
    };

    function mountPlayer() {
      if (destroyed || !playerHostRef.current || !w.YT?.Player) return;
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      playerHostRef.current.innerHTML = "";
      const inner = document.createElement("div");
      inner.style.width = "100%";
      inner.style.height = "100%";
      playerHostRef.current.appendChild(inner);

      ytPlayerRef.current = new w.YT.Player(inner, {
        videoId: video.videoId,
        width: "100%",
        height: "100%",
        playerVars: {
          autoplay: 1,
          rel: 0,
          modestbranding: 1,
          cc_load_policy: 1,
        },
        events: {
          onReady: (e: { target: YTPlayerInstance }) => {
            // Principe de base (Olivier 29/12) : sous-titres/script
            // YouTube présents, jamais désactivés — c'est la
            // transcription fournie par YouTube qui facilite le
            // doublage, traduite ensuite dans la langue choisie.
            try {
              e.target.loadModule?.("captions");
            } catch {
              // ignore
            }
            // Curseur bougé AVANT que le lecteur soit prêt : les appels
            // setVolume/mute d'alors sont ignorés par le lecteur, donc
            // réappliquer ici le niveau exact de l'utilisateur (cause
            // original audible curseur à 0, retest 28/12).
            if (dubModeRef.current || origVolumeTouchedRef.current || dubVolumeAppliedRef.current) {
              applyDucking();
              setTimeout(() => applyDucking(), 250);
            }
          },
          onApiChange: () => {
            if (dubModeRef.current || origVolumeTouchedRef.current || dubVolumeAppliedRef.current) {
              applyDucking();
            }
          },
          onStateChange: (e: { data: number }) => {
            // Play/pause/buffering : réappliquer immédiatement le niveau
            // exact du curseur (mode doublage, ou curseur bougé par
            // l'utilisateur avant lancement — le lecteur peut désactiver
            // le mute tout seul au play).
            if (dubModeRef.current || origVolumeTouchedRef.current || dubVolumeAppliedRef.current) {
              applyDucking();
              setTimeout(() => applyDucking(), 250);
            }
            void e;
          },
        },
      });
    }

    if (w.YT?.Player) {
      mountPlayer();
    } else {
      const prevReady = w.onYouTubeIframeAPIReady;
      w.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        mountPlayer();
      };
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(tag);
      }
    }

    return () => {
      destroyed = true;
      try {
        ytPlayerRef.current?.destroy();
      } catch {
        // ignore
      }
      ytPlayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video.videoId]);

  function seekToSecond(sec: number) {
    try {
      ytPlayerRef.current?.seekTo(sec, true);
      ytPlayerRef.current?.playVideo();
      if (dubModeRef.current) {
        applyDucking();
        setTimeout(() => applyDucking(), 300);
      }
      if (dubActiveRef.current) {
        currentSegIdxRef.current = -1;
        currentSegKeyRef.current = null;
        // Recul/avance manuel explicite : les segments à partir de la
        // nouvelle position redeviennent jouables, curseur réinitialisé.
        for (const seg of dubSegments) {
          if (seg.endSec > sec) playedSegsRef.current.delete(playedSegmentKey(seg));
        }
        for (const seg of dubSegments) {
          if (seg.endSec <= sec) playedSegsRef.current.add(playedSegmentKey(seg));
        }
        lastPlayedStartRef.current = sec;
        lastPlayedEndRef.current = sec;
        spokenRef.current = spokenRef.current.filter((x) => x.startSec < sec);
        lastTimeRef.current = sec;
        if (audioElRef.current) {
          killAudio(audioElRef.current);
          audioElRef.current = null;
        }
      }
    } catch {
      // ignore
    }
  }

  // Coupure immédiate et définitive d'une voix : volume à zéro d'abord
  // (silence instantané, même si pause() met un instant à s'appliquer),
  // puis pause, retrait de la source et load() pour vider le tampon.
  function killAudio(a: HTMLAudioElement) {
    try {
      a.volume = 0;
      a.muted = true;
      a.pause();
      a.removeAttribute("src");
      a.load();
    } catch { /* ignore */ }
  }

  function stopDubbing(unmuteOriginal = true) {
    dubAbortRef.current = true;
    dubActiveRef.current = false;
    dubModeRef.current = false;
    // Coupe TOUTES les voix créées, pas seulement la dernière référencée
    liveAudioRef.current.forEach(killAudio);
    liveAudioRef.current.clear();
    dubRunRef.current += 1;
    setDubActive(false);
    setDubLoading(false);
    setDubPreparingMore(false);
    setDubProgress(0);
    setDubStatusText("");
    setCurrentCaption("");
    currentSegIdxRef.current = -1;
    currentSegKeyRef.current = null;
    playedSegsRef.current.clear();
    lastPlayedStartRef.current = Number.NEGATIVE_INFINITY;
        lastPlayedEndRef.current = Number.NEGATIVE_INFINITY;
    isSwitchingSegRef.current = false;
    bufferingRef.current = false;
    lastTimeRef.current = 0;
    if (audioElRef.current) {
      killAudio(audioElRef.current);
      audioElRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    // Règle Olivier : le volume reste EXACTEMENT à la position du
    // curseur, dans tous les cas (arrêt explicite compris) — jamais
    // augmenté ni rabaissé automatiquement par l'outil.
    void unmuteOriginal;
    keepUserVolumeLevel();
  }

  function handleClose() {
    closedRef.current = true;
    stopDubbing(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    // Fermeture = silence total : lecteur en pause ET muet, pour qu'aucun
    // fragment (y compris une piste doublée servie par YouTube) ne soit
    // réentendu après la fermeture (retest 28/12).
    try {
      ytPlayerRef.current?.pauseVideo();
      ytPlayerRef.current?.mute();
    } catch { /* ignore */ }
    onClose();
  }

  useEffect(() => {
    const cacheMap = audioCacheRef.current;
    const inflightMap = inflightAudioRef.current;
    return () => {
      closedRef.current = true;
      stopDubbing(false);
      cacheMap.forEach((url) => URL.revokeObjectURL(url));
      cacheMap.clear();
      inflightMap.clear();
    };
  }, [video.videoId]);

  function dubFailureMessage(lang: string = dubLangRef.current): string {
    const d = getDict(lang);
    return lastDubFailureRef.current === "quota_daily"
      ? d.dubQuotaMsg
      : lastDubFailureRef.current === "rate_limit_minute"
        ? d.dubRateLimitMsg
        : lastDubFailureRef.current === "permission"
          ? d.dubPermissionMsg
          : lastDubFailureRef.current === "network"
            ? d.dubNetworkMsg
            : d.dubErrorMsg;
  }
  function showDubError(message: string, lang: string) {
    setDubErrorLang(lang);
    setDubError(message);
  }

  // Génère / met en cache la voix studio HD Gemini TTS (homme/femme + ton + rythme)
  function getSegmentAudioUrl(
    segIndex: number,
    segments: DubSegment[],
    profile: SpeakerProfile | null,
    lang: string = dubLangRef.current
  ): Promise<string | null> {
    const seg = segments[segIndex];
    if (!seg) return Promise.resolve(null);
    const voiceVariant = voiceVariantForSegment(seg, profile?.speakers);
    const key = dubAudioCacheKey(video.videoId, lang, segmentKey(seg), voiceVariant);
    const cached = cachedAudioUrlForSegment(seg, lang, profile?.speakers);
    if (cached) return Promise.resolve(cached);

    const existingPromise = inflightAudioRef.current.get(key);
    if (existingPromise) return existingPromise;
    // Même segment, autre variante de voix (registre qui grandit) :
    // une seule génération en vol par segment+langue, jamais deux
    // audios concurrents pour la même réplique.
    const segPrefix = dubAudioCacheKey(video.videoId, lang, segmentKey(seg), "");
    for (const [k, promise] of inflightAudioRef.current) {
      if (k.startsWith(segPrefix)) return promise;
    }

    const p = (async () => {
      try {
        const res = await fetch("/api/dubbing/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: seg.text,
            gender: seg.gender || profile?.primaryGender || "male",
            ageGroup: seg.ageGroup || profile?.ageGroup || "adult",
            tone: seg.tone || profile?.tone || "warm and natural",
            pace: seg.pace || profile?.pace || "normal",
            speakerId: seg.speakerId,
            voiceVariant,
            durationSec: Math.max(1.5, seg.endSec - seg.startSec),
            targetLang: lang,
          }),
        });
        if (!res.ok) {
          failedAudioRef.current.add(key);
          try {
            const j = (await res.json()) as { reason?: string };
            noteDubFailureReason(j.reason);
          } catch { /* raison illisible : message générique */ }
          return null;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        audioCacheRef.current.set(key, url);
        failedAudioRef.current.delete(key);
        return url;
      } catch {
        failedAudioRef.current.add(key);
        if (!lastDubFailureRef.current) lastDubFailureRef.current = "network";
        return null;
      } finally {
        inflightAudioRef.current.delete(key);
      }
    })();

    inflightAudioRef.current.set(key, p);
    return p;
  }

  function segmentAudioCacheKey(seg: DubSegment): string {
    const variant = voiceVariantForSegment(seg, speakerProfile?.speakers);
    return dubAudioCacheKey(video.videoId, dubLang, segmentKey(seg), variant);
  }

  // Audio déjà généré pour CE segment, quelle que soit la variante de
  // voix au moment de la génération : le registre d'intervenants grandit
  // au fil des tranches, la variante calculée peut changer, et un
  // segment pourtant prêt devenait invisible pour l'activation et la
  // lecture (démarrage retardé, régénération inutile). Même segment =
  // même audio entendu et exporté (export exact préservé).
  function cachedAudioUrlForSegment(
    seg: DubSegment,
    lang: string,
    speakers: DubSpeaker[] | undefined
  ): string | undefined {
    const exact = audioCacheRef.current.get(
      dubAudioCacheKey(video.videoId, lang, segmentKey(seg), voiceVariantForSegment(seg, speakers))
    );
    if (exact) return exact;
    const prefix = dubAudioCacheKey(video.videoId, lang, segmentKey(seg), "");
    for (const [k, url] of audioCacheRef.current) {
      if (k.startsWith(prefix)) return url;
    }
    return undefined;
  }
  function hasCachedAudioForSegment(
    seg: DubSegment,
    lang: string,
    speakers: DubSpeaker[] | undefined
  ): boolean {
    return cachedAudioUrlForSegment(seg, lang, speakers) !== undefined;
  }
  function hasFailedAudioForSegment(seg: DubSegment, lang: string): boolean {
    const prefix = dubAudioCacheKey(video.videoId, lang, segmentKey(seg), "");
    for (const k of failedAudioRef.current) {
      if (k.startsWith(prefix)) return true;
    }
    return false;
  }

  // Boucle de synchronisation HAUTE PRÉCISION (100 ms) :
  // - Démarre pile à startSec
  // - S'arrête pile à endSec quand l'orateur fait une pause ou se tait
  // - Reste 100 % silencieux pendant les pauses/transitions de la vidéo
  useEffect(() => {
    if (!dubActive || dubSegments.length === 0) return;

    applyDucking();

    const interval = setInterval(async () => {
      const player = ytPlayerRef.current;
      if (!player || !dubActiveRef.current) return;

      let state = 1;
      let curTime = 0;
      try {
        state = player.getPlayerState();
        curTime = player.getCurrentTime();
      } catch {
        return;
      }

      // Ducking maintenu : original baissé sous la voix, jamais coupé sauf curseur à 0
      try {
        const v = Math.min(100, Math.max(0, origVolumeRef.current));
        if (v <= 0) {
          if (typeof player.isMuted === "function" && !player.isMuted()) player.mute();
        } else {
          if (typeof player.isMuted === "function" && player.isMuted()) player.unMute();
          player.setVolume?.(v);
        }
      } catch {
        // ignore
      }

      // Recul du lecteur (seek de recalage interne, buffering, ou
      // recul manuel dans le lecteur YouTube) : JAMAIS de purge des
      // répliques déjà prononcées. Cause racine répétitions x2-4
      // (retest Kevin 29/12) : le seek de recalage vers le début de
      // la réplique attendue reculait de > 2,5 s, était pris pour un
      // recul manuel, purgeait l'ensemble des joués et réinitialisait
      // le curseur monotone -> passages déjà entendus rejoués, retard
      // croissant. Seul un seek explicite via l'interface (moments
      // clés, seekToSecond) ré-autorise les répliques. Ici on coupe
      // seulement la voix en cours si elle ne correspond plus.
      if (curTime < lastTimeRef.current - 2.5) {
        currentSegIdxRef.current = -1;
        currentSegKeyRef.current = null;
        if (audioElRef.current) {
          killAudio(audioElRef.current);
          audioElRef.current = null;
        }
      }
      lastTimeRef.current = curTime;

      if (state === 2) {
        if (voiceHoldRef.current) {
          // La voix finit sa réplique pendant que la vidéo attend ;
          // dès qu'elle se termine, reprise recalée sur la suivante.
          if (!audioElRef.current || audioElRef.current.ended) {
            voiceHoldRef.current = false;
            currentSegIdxRef.current = -1;
            currentSegKeyRef.current = null;
            const following = nextUnplayedSegment(
              dubSegments, playedSegsRef.current, lastPlayedEndRef.current
            );
            if (following) {
              try { player.seekTo(following.startSec, true); } catch { /* ignore */ }
              lastTimeRef.current = following.startSec;
            }
            try { player.playVideo(); } catch { /* ignore */ }
          }
          return;
        }
        if (audioElRef.current && !audioElRef.current.paused) {
          audioElRef.current.pause();
        }
        // Reprise alignée dès que la réplique attendue est prête ET
        // que le script couvre jusqu'à elle (ou est terminé) : sans
        // cette couverture, reprendre rejouerait l'original seul dans
        // un trou non encore analysé, en oscillation pause/lecture
        // (retest Kevin 29/12 : anglais seul ~2 min après démarrage).
        if (bufferingRef.current) {
          const nextSeg = nextUnplayedSegment(
            dubSegments,
            playedSegsRef.current,
            lastPlayedEndRef.current
          );
          const coveredToNext =
            !nextSeg ||
            dubScriptDoneRef.current ||
            nextSeg.startSec <= curTime + 4 ||
            coveredRangesRef.current.some(
              (r) => r.start <= curTime + 1 && r.end >= nextSeg.startSec - 1
            );
          if (
            coveredToNext &&
            (!nextSeg ||
              hasCachedAudioForSegment(nextSeg, dubLang, speakerProfile?.speakers) ||
              // Audio définitivement en échec : reprendre et sauter la
              // réplique plutôt que rester en pause de recalage pour
              // toujours (qualité d'abord, mais jamais de blocage).
              hasFailedAudioForSegment(nextSeg, dubLang))
          ) {
            bufferingRef.current = false;
            setDubPreparingMore(false);
            // Reprise sur le DÉBUT de la réplique si la pause a
            // dépassé son timecode : jamais une réplique jouée en
            // retard ni tronquée (répétition/décalage perçus).
            if (nextSeg && curTime > nextSeg.startSec + 0.5) {
              try { player.seekTo(nextSeg.startSec, true); } catch { /* ignore */ }
              lastTimeRef.current = nextSeg.startSec;
            }
            try { player.playVideo(); } catch { /* ignore */ }
          }
        }
        return;
      }
      if (state === 1 && !closedRef.current && dubActiveRef.current && audioElRef.current && audioElRef.current.paused && currentSegIdxRef.current >= 0) {
        const curSeg = dubSegments[currentSegIdxRef.current];
        if (curSeg && curTime < curSeg.endSec) {
          audioElRef.current.play().catch(() => {});
        }
      }
      if (state !== 1 || isSwitchingSegRef.current) return;

      // Remappage de l'index courant après fusion de tranche : retrouver
      // le segment réellement en lecture par son identité, pas son index.
      if (currentSegKeyRef.current) {
        const remapped = dubSegments.findIndex(
          (s) => playedSegmentKey(s) === currentSegKeyRef.current
        );
        currentSegIdxRef.current = remapped;
        if (remapped === -1) currentSegKeyRef.current = null;
      }

      // Voix en cours : jamais coupée avant la réplique suivante
      // chronologique (l'ancien arrêt à endSec+1,2 tronquait la voix
      // et créait des trous). Elle se termine, ou la suivante prend
      // le relais à son timecode, dans l'ordre, une seule fois.
      if (currentSegIdxRef.current >= 0) {
        const activeSeg = dubSegments[currentSegIdxRef.current];
        const following = nextUnplayedSegment(
          dubSegments,
          playedSegsRef.current,
          lastPlayedEndRef.current
        );
        const audioDone =
          !audioElRef.current || audioElRef.current.ended;
        if (
          activeSeg && !audioDone && following &&
          curTime >= following.startSec - 0.05
        ) {
          // Overrun TTS : voix plus longue que sa fenêtre. Jamais
          // coupée net (séquence mal faite/décalage Kevin 2:41) :
          // pause de recalage, la voix finit, reprise sur la suivante.
          voiceHoldRef.current = true;
          setDubPreparingMore(true);
          try { player.pauseVideo(); } catch { /* ignore */ }
          return;
        }
        if (
          activeSeg &&
          (audioDone ||
            (!following && curTime >= activeSeg.endSec + 2))
        ) {
          if (audioElRef.current) {
            killAudio(audioElRef.current);
            audioElRef.current = null;
          }
          currentSegIdxRef.current = -1;
          currentSegKeyRef.current = null;
          setCurrentCaption(lastCaptionRef.current || dubStatusText || t.dubPreparingTitle);
        } else {
          return;
        }
      }

      // FILE STRICTEMENT CHRONOLOGIQUE (audit fondamental 29/12,
      // Kevin HEAD 1d3404a : départ sans voix, répétitions/hors ordre,
      // retard, trous). On ne prononce QUE le prochain segment non
      // joué dans l'ordre des startSec, une seule fois. Fini :
      // - findIndex « segment actif à curTime » dans l'ordre du
      //   tableau (un segment tardif passait avant un plus tôt) ;
      // - segments « dépassés » abandonnés en silence (trous) : si la
      //   vidéo a dépassé le prochain segment, on recule à son début
      //   et on le prononce, jamais on ne le saute ;
      // - vidéo qui avance sans audio doublé prêt : pause de
      //   chargement recalée sur le début du segment attendu.
      const coveredUntil = coveredRangesRef.current.reduce(
        (mx, r) => (r.start <= curTime + 5 ? Math.max(mx, r.end) : mx),
        0
      );
      const nextSeg = nextUnplayedSegment(
        dubSegments,
        playedSegsRef.current,
        lastPlayedEndRef.current
      );
      if (!nextSeg) {
        if (!dubScriptDoneRef.current) {
          setCurrentCaption(`${t.dubPreparingTitle} (${dubLang.toUpperCase()})…`);
          if (curTime >= coveredUntil - 1 && coveredUntil > 0) {
            bufferingRef.current = true;
            setDubPreparingMore(true);
            try { player.pauseVideo(); } catch { /* ignore */ }
          }
        }
        return;
      }
      const nextReady = hasCachedAudioForSegment(
        nextSeg,
        dubLang,
        speakerProfile?.speakers
      );
      const nextFailed = hasFailedAudioForSegment(nextSeg, dubLang);
      if (curTime < nextSeg.startSec - 0.05) {
        // Silence avant la prochaine réplique : la vidéo ne traverse
        // un trou que si le script le couvre (silence confirmé) ;
        // sinon pause de chargement avant le trou, jamais l'original
        // seul qui avance dans une zone non analysée.
        const gapCovered =
          dubScriptDoneRef.current || coveredUntil >= nextSeg.startSec - 1;
        if (!gapCovered && curTime >= coveredUntil - 1) {
          bufferingRef.current = true;
          setDubPreparingMore(true);
          setDubStatusText(`${t.dubPreparingTitle} (${dubLang.toUpperCase()})…`);
          try { player.pauseVideo(); } catch { /* ignore */ }
          return;
        }
        if (!nextReady && !nextFailed && nextSeg.startSec - curTime <= 2) {
          bufferingRef.current = true;
          setDubPreparingMore(true);
          setDubStatusText(`${t.dubPreparingTitle} (${dubLang.toUpperCase()})…`);
          void getSegmentAudioUrl(
            dubSegments.indexOf(nextSeg),
            dubSegments,
            speakerProfile,
            dubLang
          );
          try {
            player.seekTo(nextSeg.startSec, true);
            player.pauseVideo();
          } catch { /* ignore */ }
          lastTimeRef.current = nextSeg.startSec;
        }
        return;
      }
      // Segment dû ou dépassé.
      if (!nextReady && !nextFailed) {
        bufferingRef.current = true;
        setDubPreparingMore(true);
        setDubStatusText(`${t.dubPreparingTitle} (${dubLang.toUpperCase()})…`);
        void getSegmentAudioUrl(
          dubSegments.indexOf(nextSeg),
          dubSegments,
          speakerProfile,
          dubLang
        );
        try {
          if (curTime > nextSeg.startSec + 0.5) {
            player.seekTo(nextSeg.startSec, true);
            lastTimeRef.current = nextSeg.startSec;
          }
          player.pauseVideo();
        } catch { /* ignore */ }
        return;
      }
      if (curTime > nextSeg.endSec + 0.3) {
        // Dépassé pendant une dérive : reculer à son début et le
        // prononcer dans l'ordre, jamais l'abandonner (trou) ni le
        // jouer en retard sur l'image (désynchronisation).
        try { player.seekTo(nextSeg.startSec, true); } catch { /* ignore */ }
        lastTimeRef.current = nextSeg.startSec;
        return;
      }
      const seg = nextSeg;
      const idx = dubSegments.indexOf(seg);
      if (idx === -1) return;
      // Précharge les répliques suivantes pendant la lecture (génération en arrière-plan)
      {
        const chronological = [...dubSegments].sort(
          (a, b) => a.startSec - b.startSec || a.endSec - b.endSec
        );
        const pos = chronological.indexOf(seg);
        for (let k = pos + 1; k <= Math.min(pos + 3, chronological.length - 1); k++) {
          void getSegmentAudioUrl(
            dubSegments.indexOf(chronological[k]),
            dubSegments,
            speakerProfile,
            dubLang
          );
        }
      }
      // Garde anti-rejeu : même réplique (ou quasi identique) déjà
      // prononcée dans les 30 dernières secondes de vidéo = sautée.
      const fp = textFingerprint(seg.text);
      // Déduplication phrase par phrase, indépendante de l'origine du
      // segment (cache ancien ou génération fraîche) : retest 28/12,
      // phrase entendue ×3 noyée dans des segments plus longs.
      const alreadySpoken =
        // Même réplique exacte déjà prononcée dans cette lecture :
        // jamais deux fois, même décalée loin (répétitions 7:35/8:40).
        spokenRef.current.some((x) => x.fp === fp) ||
        isRepeatedSpokenText(seg.text, spokenRef.current, seg.startSec, 75);
      if (alreadySpoken || isGenericDubText(seg.text)) {
        playedSegsRef.current.add(playedSegmentKey(seg));
        return;
      }
      isSwitchingSegRef.current = true;
      currentSegIdxRef.current = idx;
      currentSegKeyRef.current = playedSegmentKey(seg);
      playedSegsRef.current.add(playedSegmentKey(seg));
      const prevLastPlayedEnd = lastPlayedEndRef.current;
      lastPlayedStartRef.current = seg.startSec;
      lastPlayedEndRef.current = Math.max(lastPlayedEndRef.current, seg.endSec);
      // Empreinte prononcée dès la RÉSERVATION du segment, pas après
      // génération : un doublon renormalisé arrivant pendant l'attente
      // réseau est ainsi bloqué lui aussi (une seule lecture).
      spokenRef.current.push({ fp, sentences: sentenceFingerprints(seg.text), startSec: seg.startSec });
      const claimedKey = playedSegmentKey(seg);

      try {
        if (audioElRef.current) {
          killAudio(audioElRef.current);
          audioElRef.current = null;
        }

        const audioUrl = await getSegmentAudioUrl(idx, dubSegments, speakerProfile, dubLang);
        if (closedRef.current || !dubActiveRef.current || currentSegKeyRef.current !== claimedKey) return;

        // Temps FRAIS du lecteur après l'attente réseau : l'offset calculé
        // avant la génération mettait la voix en retard sur l'image.
        let freshTime = curTime;
        try {
          freshTime = player.getCurrentTime();
        } catch {
          // ignore
        }
        if (freshTime > seg.startSec + 0.6) {
          // Audio prêt mais vidéo déjà passée : ne jamais sauter la
          // réplique (trou) ni la jouer en retard. On la dé-réserve,
          // on recule la vidéo à son début, la file chronologique la
          // reprendra dans l'ordre, une seule fois.
          playedSegsRef.current.delete(playedSegmentKey(seg));
          spokenRef.current = spokenRef.current.filter(
            (x) => x.startSec !== seg.startSec
          );
          lastPlayedEndRef.current = prevLastPlayedEnd;
          currentSegIdxRef.current = -1;
          currentSegKeyRef.current = null;
          try { player.seekTo(seg.startSec, true); } catch { /* ignore */ }
          lastTimeRef.current = seg.startSec;
          return;
        }

        if (audioUrl) {
          // Une seule voix à la fois : couper toute voix précédente.
          liveAudioRef.current.forEach(killAudio);
          liveAudioRef.current.clear();
          const audio = new Audio(audioUrl);
          audio.volume = dubVolumeRef.current / 100;
          const preCalibrated = calibratedRateRef.current.get(dubAudioCacheKey(video.videoId, dubLang, segmentKey(seg), "rate"));
          if (preCalibrated) {
            audio.playbackRate = preCalibrated;
          } else {
            const windowSec = Math.max(2, seg.endSec - seg.startSec);
            audio.onloadedmetadata = () => {
              if (audio.duration && Number.isFinite(audio.duration)) {
                audio.playbackRate = dubVoiceRate(audio.duration, windowSec);
              }
            };
          }
          // Si on démarre légèrement après startSec (ex. seek au milieu d'une phrase), on recale aussi l'audio !
          const offsetInSeg = Math.max(0, freshTime - seg.startSec);
          if (offsetInSeg > 0.4) {
            audio.currentTime = offsetInSeg;
          }
          audioElRef.current = audio;
          liveAudioRef.current.add(audio);
          audio.onended = () => liveAudioRef.current.delete(audio);
          // Garde anti-fragment résiduel : si le lecteur a été fermé (ou le
          // doublage arrêté) entre la création et le démarrage réel de la
          // voix, la couper dès qu'elle tente de jouer.
          audio.onplaying = () => {
            if (closedRef.current || !dubActiveRef.current) {
              killAudio(audio);
              return;
            }
            // Sous-titre affiché au démarrage RÉEL de la voix : l'afficher
            // à la création de l'audio le mettait en avance de quelques
            // secondes sur la parole entendue (retest Kevin Trudeau).
            if (!isGenericDubText(seg.text)) {
              lastCaptionRef.current = seg.text;
              setCurrentCaption(seg.text);
            }
          };
          if (closedRef.current || !dubActiveRef.current) {
            killAudio(audio);
            return;
          }
          audio
            .play()
            .then(() => {
              if (closedRef.current || !dubActiveRef.current) killAudio(audio);
            })
            .catch(() => {});
        }
      } finally {
        isSwitchingSegRef.current = false;
      }
    }, 100);

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dubActive, dubSegments, speakerProfile, dubLang, video.videoId]);

  /**
   * Lance le doublage en LECTURE PROGRESSIVE :
   * - le script est généré par chapitres de 2 min et les voix en parallèle borné (3 à la fois) ;
   * - la lecture démarre dès les premières répliques prêtes, sans attendre la vidéo entière ;
   * - la génération continue en arrière-plan ; le cache par vidéo+langue est réutilisé ;
   * - la progression reflète les segments réellement prêts + temps restant estimé.
   */
  async function toggleSynchronizedDubbing() {
    if (dubActive) {
      stopDubbing(true);
      return;
    }
    await startDubbing(dubLang, 0);
  }

  /**
   * Démarre (ou relance) le doublage dans `lang`. En cas d'échec avant
   * activation, un retry automatique silencieux est tenté une fois avant
   * d'afficher l'erreur (test live : 1er clic en échec, 2e réussi).
   */
  async function startDubbing(lang: string, attempt: number, resumePos?: number) {
    const runId = ++dubRunRef.current;
    const alive = () => !dubAbortRef.current && dubRunRef.current === runId;
    dubAbortRef.current = false;
    // Purge de tout état périmé d'un run/langue précédent AVANT le
    // tampon : un segment FR ultérieur déjà en mémoire ne doit jamais
    // jouer pendant que la vidéo est au début (retest Kevin edb7ddb).
    dubActiveRef.current = false;
    setDubActive(false);
    liveAudioRef.current.forEach(killAudio);
    liveAudioRef.current.clear();
    if (audioElRef.current) { killAudio(audioElRef.current); audioElRef.current = null; }
    playedSegsRef.current.clear();
    spokenRef.current = [];
    currentSegIdxRef.current = -1;
    currentSegKeyRef.current = null;
    bufferingRef.current = false;
    isSwitchingSegRef.current = false;
    setDubSegments([]);
    setCurrentCaption("");
    dubModeRef.current = true;
    dubVolumeAppliedRef.current = true;
    setDubLoading(true);
    setDubError(null);
    setDubErrorLang(null);
    lastDubFailureRef.current = null;
    setDubProgress(0);
    setDubStatusText(`${t.dubPreparingTitle} (${lang.toUpperCase()})…`);
    // Position réelle du curseur = ref mise à jour dès que
    // l'utilisateur le bouge ; ne pas l'écraser par un état React
    // possiblement périmé (curseur à 0 redevenu audible).

    let startPos = 0;
    try {
      // Ne pas écraser le volume d'origine mémorisé lors d'une relance
      // (changement de langue / retry) où l'original est déjà ducké.
      if (prevVolumeRef.current === null) {
        prevVolumeRef.current = ytPlayerRef.current?.getVolume?.() ?? 100;
      }
      // Pause AVANT de lire la position : l'autoplay avance pendant
      // le clic, la position exacte de lancement doit être figée,
      // puis seek explicite dessus pendant tout le tampon.
      ytPlayerRef.current?.pauseVideo();
      startPos = resumePos ?? ytPlayerRef.current?.getCurrentTime() ?? 0;
      dubStartPosRef.current = startPos;
      lastTimeRef.current = startPos;
      lastPlayedStartRef.current = startPos;
      lastPlayedEndRef.current = startPos;
      try {
        ytPlayerRef.current?.seekTo(startPos, true);
        ytPlayerRef.current?.pauseVideo();
      } catch { /* ignore */ }
      // Niveau du curseur appliqué AVANT pause et sonde : la sonde
      // dure jusqu'à ~2,5 s et loadModule peut réveiller le lecteur ;
      // l'original ne doit jamais être audible à pleine voix pendant
      // ce temps si le curseur est à 0.
      applyDucking();
      ytPlayerRef.current?.pauseVideo();

      // Ducking dès la préparation : si la lecture reprend, l'original
      // n'est jamais à pleine voix sous le doublage.
      applyDucking();
    } catch {
      // ignore
    }

    // Durée RÉELLE du lecteur d'abord : l'étiquette de recherche peut être
    // absente/fausse (repli 4 min) et tronquait le script d'une vidéo de
    // 9 min — doublage « 100 % » puis vide avant la fin (retour Olivier).
    const labelSec = parseTimestampToSeconds(video.durationLabel || "");
    let playerSec = 0;
    try {
      playerSec = ytPlayerRef.current?.getDuration?.() ?? 0;
    } catch { /* ignore */ }
    const totalSec = Math.max(
      30,
      playerSec > 0 ? Math.ceil(playerSec) : labelSec > 0 ? labelSec : 240
    );
    const totalLabel = `${Math.floor(totalSec / 3600) > 0 ? `${Math.floor(totalSec / 3600)}:` : ""}${String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(totalSec % 60)).padStart(2, "0")}`;
    const chunkLen = 120;
    const totalChunks = Math.max(1, Math.ceil(totalSec / chunkLen));
    const startedAt = Date.now();

    const cachedEntry = segmentsByLangRef.current.get(dubSegmentsCacheKey(video.videoId, lang));
    const sharedProfile = sharedProfileRef.current;
    // Registre partagé entre langues mais EXTENSIBLE : identité stable
    // pour les voix connues, ajout des nouveaux intervenants réels
    // (le verrouillage strict figeait un compte faux, ex. « 2 voix »
    // pour un débat 1 contre 20).
    let sharedRegistry = sharedProfile?.speakers ?? [];
    const cachedExtended = extendRegistryWithSegments(
      cachedEntry?.segments ?? [],
      sharedRegistry
    );
    sharedRegistry = cachedExtended.registry;
    // Nettoyage du cache à la lecture : doublons/chevauchements/phrases
    // répétées filtrés avant lecture, cache réécrit nettoyé (aucun appel API).
    let allSegments: DubSegment[] = cleanCachedDubSegments(cachedExtended.segments);
    if (cachedEntry) {
      segmentsByLangRef.current.set(dubSegmentsCacheKey(video.videoId, lang), {
        segments: allSegments,
        profile: cachedEntry.profile,
        complete: cachedEntry.complete,
      });
    }
    let detectedProfile: SpeakerProfile | null =
      cachedEntry?.profile ?? sharedProfile ?? null;
    if (detectedProfile && sharedRegistry.length > 0) {
      detectedProfile = { ...detectedProfile, speakers: sharedRegistry };
    }
    // Segments partiels (bascule pendant la préparation) : le script
    // n'est « terminé » que si l'entrée en cache est complète.
    let scriptDone = Boolean(cachedEntry?.complete);
    // Cache « complet » mais tronqué (retest dialogue 1:34 : FR jusqu'à
    // 0:55 puis anglais jusqu'à la fin, sous-titre figé) : si les
    // segments ne couvrent pas jusqu'à près de la fin réelle, le script
    // n'est PAS terminé — les tranches manquantes seront régénérées et
    // la pause de recalage annoncée prendra le relais, jamais l'anglais
    // seul en silence.
    const cachedMaxEnd = allSegments.reduce((mx, seg) => Math.max(mx, seg.endSec), 0);
    const firstCachedStart = allSegments.length
      ? Math.min(...allSegments.map((seg) => seg.startSec))
      : Number.POSITIVE_INFINITY;
    // Cache "complet" sans segment près du début alors qu'on lance au
    // début : trou initial non analysé, pas un silence confirmé.
    // Le marquer incomplet force la régénération de la tranche 0 au
    // lieu d'activer sur un segment périmé ultérieur (Kevin edb7ddb).
    // Trou de début dans le cache (Kevin cd2cfb1 : trou 75 s, anglais
    // seul, FR ~3:26) : un cache « complet » avec un trou franc dans
    // la fenêtre de démarrage n'est pas complet — la tranche de
    // départ sera régénérée de façon ciblée ci-dessous.
    const cachedStartHole =
      allSegments.length > 0
        ? startCoverageHoleSec(
            allSegments,
            startPos,
            dubBufferTargetSec(totalSec, sharedRegistry.length || 1)
          )
        : 0;
    if (
      scriptDone &&
      (cachedMaxEnd < totalSec - 20 ||
        cachedStartHole > 0 ||
        (startPos < 20 && firstCachedStart > startPos + 20))
    ) {
      scriptDone = false;
      if (cachedEntry) {
        segmentsByLangRef.current.set(dubSegmentsCacheKey(video.videoId, lang), {
          segments: allSegments,
          profile: cachedEntry.profile,
          complete: false,
        });
      }
    }
    dubScriptDoneRef.current = scriptDone;
    // Couverture honnête : le cache ne couvre qu'à partir de son
    // premier segment réel, jamais depuis 0 d'office (c'est ce
    // « 0 » qui masquait le trou de début de 75 s, Kevin cd2cfb1).
    coveredRangesRef.current = scriptDone
      ? [{ start: 0, end: totalSec }]
      : cachedMaxEnd > 0 && Number.isFinite(firstCachedStart)
        ? [{ start: firstCachedStart, end: cachedMaxEnd }]
        : [];
    // Tranches ayant EXPLICITEMENT confirmé noSpeech (serveur strict
    // ae5ee8d). Un compteur seul ne suffit pas : le message « Aucune
    // parole » exige TOUTES les tranches de la vidéo confirmées.
    const noSpeechChunkSet = new Set<number>();
    let activated = false;
    // Trou de début persistant après régénération ciblée : échec
    // honnête dédié (message + Réessayer, vidéo en pause au départ),
    // jamais d'activation dans l'anglais seul ni de retry automatique
    // qui brûlerait les crédits gratuits (Kevin cd2cfb1).
    let startHoleFailed = false;
    // État quota TERMINAL (retest 28/12 : préparation figée à 0 %
    // indéfiniment, aucun Réessayer) : dès qu'un quota est signalé,
    // plus aucun appel, worker, battement ni retry automatique ;
    // sortie de l'overlay avec message honnête + Réessayer, cache
    // segments/audio conservé pour une relance économe.
    let quotaTerminal = false;
    let quotaNoticeShown = false;
    // Quota PENDANT la lecture (retest Kevin 29/12 : pourcentage
    // arrière-plan disparu d'un coup, voix FR arrêtée, aucun message) :
    // ne jamais masquer l'indicateur ni disparaître en silence.
    // Préparation arrêtée proprement, lecture des segments déjà prêts
    // (cache) conservée, message honnête localisé dans la langue de
    // doublage + Réessayer visible même doublage actif. Mécanique
    // commune à toutes les langues.
    const showQuotaStoppedDuringPlayback = () => {
      if (!activated) return;
      const msg = getDict(lang).dubQuotaStoppedMsg;
      setDubPreparingMore(true);
      setDubStatusText(msg);
      if (!quotaNoticeShown) {
        quotaNoticeShown = true;
        failedAudioRef.current.clear();
        showDubError(msg, lang);
      }
    };
    const noteQuotaTerminal = () => {
      if (lastDubFailureRef.current === "quota_daily") quotaTerminal = true;
      if (quotaTerminal) showQuotaStoppedDuringPlayback();
      return quotaTerminal;
    };
    // Compteur initialisé depuis le cache audio : une bascule de langue
    // ne repart jamais de zéro visiblement.
    let readyCount = allSegments.filter((seg) =>
      hasCachedAudioForSegment(seg, lang, detectedProfile?.speakers)
    ).length;
    let okAudioCount = readyCount;
    const enqueued = new Set<string>();
    const queue: string[] = [];
    // Activité réelle en cours (tranche de script, traduction…),
    // affichée pendant la préparation pour ne jamais donner
    // l'impression d'un blocage figé (retest 28/12 : 95 % figé > 2 min).
    let activityLabel = "";

    const updateProgress = () => {
      if (!alive() || (quotaTerminal && !activated)) return;
      const knownTotal = Math.max(allSegments.length, 1);
      if (!activated) {
        // Avant démarrage : progression du TAMPON de démarrage et
        // estimation du temps avant lecture, pas du total de la vidéo
        // (retest : « 10/755 · ~73 min » bloquait un débat d'1 h 51).
        const firstIdx = Math.max(
          0,
          allSegments.findIndex((seg) => seg.endSec > startPos)
        );
        const bufferTarget = dubDifficulty({
          totalSec,
          speakers: detectedProfile?.speakers ?? [],
          segments: allSegments,
        }).bufferTargetSec;
        const bufferSegs: DubSegment[] = [];
        for (let i = firstIdx; i < allSegments.length; i++) {
          bufferSegs.push(allSegments[i]);
          // Tampon mesuré en temps vidéo couvert depuis la position,
          // pas en somme de durées (les chevauchements gonflaient le
          // tampon affiché : 112 s de préparation, départ réel ~3 min).
          if (allSegments[i].endSec - startPos >= bufferTarget) break;
        }
        // Échecs TTS jamais comptés comme prêts (audit 28/12 : 95 %
        // affiché alors que l'activation refusait encore de démarrer).
        const bufferReady = bufferSegs.filter((seg) =>
          hasCachedAudioForSegment(seg, lang, detectedProfile?.speakers)
        ).length;
        // Jamais de faux 95 % figé (retest : 95 % > 5 min alors que
        // l'activation refusait) : avant démarrage, le pourcentage
        // reflète le tampon réel plafonné à 90 %, ou la couverture de
        // script réelle s'il n'y a encore aucun segment. 100 %
        // uniquement quand tout est prêt jusqu'à la fin.
        const coveredSecPre = coveredRangesRef.current.reduce(
          (acc, r) => acc + Math.max(0, Math.min(r.end, totalSec) - r.start),
          0
        );
        // Progression honnête (Kevin 18e4f86 : 90 % figé, début non
        // analysé) : le tampon comptait des segments ultérieurs prêts.
        // Début manquant = plafond 50 % ; ensuite span audio contigu
        // réellement prêt rapporté au tampon cible.
        const coveredUntilPre = coveredRangesRef.current
          .filter((r) => r.start <= startPos + 2)
          .reduce((mx, r) => Math.max(mx, r.end), 0);
        const readyRecountPre = allSegments.filter((seg) =>
          hasCachedAudioForSegment(seg, lang, detectedProfile?.speakers)
        ).length;
        readyCount = readyRecountPre;
        const pct = dubWorkProgressPct({
          startHoleSec:
            allSegments.length > 0
              ? startCoverageHoleSec(allSegments, startPos, bufferTarget)
              : Number.POSITIVE_INFINITY,
          contiguousReadySpanSec: contiguousReadySpanSec(
            allSegments,
            startPos,
            (seg) => hasCachedAudioForSegment(seg, lang, detectedProfile?.speakers),
            (seg) =>
              hasCachedAudioForSegment(seg, lang, detectedProfile?.speakers) ||
              hasFailedAudioForSegment(seg, lang),
            scriptDone ? Number.POSITIVE_INFINITY : coveredUntilPre
          ),
          bufferTargetSec: bufferTarget,
          scriptCoveredRatio: coveredSecPre / Math.max(1, totalSec),
          audioReadyRatio:
            bufferSegs.length > 0 ? bufferReady / bufferSegs.length : 0,
        });
        setDubProgress(pct);
        const elapsed = Math.max(1, (Date.now() - startedAt) / 1000);
        const rate = okAudioCount / elapsed;
        const eta =
          bufferSegs.length > 0 && bufferReady >= bufferSegs.length
            ? " · tampon d'avance prêt, démarrage imminent"
            : rate > 0.02 && bufferReady < bufferSegs.length
              ? ` · démarrage dans ~${Math.max(2, Math.ceil((bufferSegs.length - bufferReady) / rate))} s`
              : " · préchargement du tampon d'avance (qualité d'abord)";
        setDubStatusText(
          `${t.dubPreparingTitle} (${lang.toUpperCase()}) · ${readyCount} segment${readyCount > 1 ? "s" : ""} prêt${readyCount > 1 ? "s" : ""}${activityLabel ? ` · ${activityLabel}` : ""} · ${Math.round(elapsed)} s${eta}`
        );
        return;
      }
      // Pourcentage honnête rapporté à la durée TOTALE de la vidéo :
      // tant que le script ne couvre pas jusqu'à la fin, le total estimé
      // est extrapolé depuis la couverture réelle — jamais 100 % avant
      // que tout soit prêt jusqu'à la fin du timing vidéo.
      const coveredSec = coveredRangesRef.current.reduce(
        (acc, r) => acc + Math.max(0, Math.min(r.end, totalSec) - r.start),
        0
      );
      const estimatedTotal =
        scriptDone || coveredSec >= totalSec - 1
          ? knownTotal
          : Math.max(
              knownTotal + 1,
              Math.round((knownTotal * totalSec) / Math.max(30, coveredSec))
            );
      readyCount = allSegments.filter((seg) =>
        hasCachedAudioForSegment(seg, lang, detectedProfile?.speakers)
      ).length;
      const counters = coherentDubCounters({
        readyRecount: readyCount,
        knownTotal: knownTotal,
        estimatedTotal,
        scriptDone,
      });
      readyCount = counters.ready;
      const fullyReady = scriptDone && readyCount >= allSegments.length;
      // Progression suivant la POSITION RÉELLE de lecture (Olivier
      // 28/12, réappliquée seule le 29/12 sans les couches détection
      // annulées) : une fois démarré, le pourcentage suit en continu
      // la position dans la durée totale, 100 % uniquement à la fin
      // réelle de la vidéo. L'état de préparation (segments prêts /
      // total estimé, ou arrêt quota) reste dans le texte de statut.
      let posSec = startPos;
      let rawDurSec = totalSec;
      let playerState = -1;
      try {
        posSec = ytPlayerRef.current?.getCurrentTime() ?? startPos;
        // Durée brute du lecteur : totalSec arrondi au plafond
        // laissait la progression figée à 99 % en fin réelle tronquée.
        rawDurSec = ytPlayerRef.current?.getDuration?.() || totalSec;
        playerState = ytPlayerRef.current?.getPlayerState?.() ?? -1;
      } catch { /* ignore */ }
      const pct =
        playerState === 0 || (rawDurSec > 0 && posSec >= rawDurSec - 0.5)
          ? 100
          : Math.min(99, Math.max(0, Math.round((posSec / Math.max(1, rawDurSec)) * 100)));
      setDubProgress(pct);
      if (quotaTerminal) {
        // État quota clair conservé, seul le pourcentage suit la lecture.
        setDubStatusText(getDict(lang).dubQuotaStoppedMsg);
      } else {
        setDubStatusText(
          fullyReady
            ? `${t.dubActiveBanner} (${lang.toUpperCase()})`
            : `${t.dubPreparingTitle} (${lang.toUpperCase()}) · ${counters.ready}/${counters.total}${activityLabel ? ` · ${activityLabel}` : ""} · arrière-plan`
        );
      }
    };

    const maybeActivate = () => {
      if (activated || !alive() || quotaTerminal) return;
      const firstIdx = allSegments.findIndex((seg) => seg.endSec > startPos);
      if (firstIdx === -1) return;
      const isReady = (i: number) =>
        Boolean(allSegments[i]) &&
        hasCachedAudioForSegment(allSegments[i], lang, detectedProfile?.speakers);
      const isSettled = (i: number) =>
        isReady(i) ||
        (Boolean(allSegments[i]) && hasFailedAudioForSegment(allSegments[i], lang));
      // Premier segment réellement prêt (un échec TTS ne bloque jamais),
      // tampon suffisant = 2 segments réglés ou ~10 s de couverture.
      let firstReadyIdx = -1;
      for (let i = firstIdx; i < Math.min(firstIdx + 4, allSegments.length); i++) {
        if (isReady(i)) { firstReadyIdx = i; break; }
        if (!isSettled(i)) break;
      }
      if (firstReadyIdx === -1) return;
      // Couverture CONTIGUË depuis la position (audit 29/12 : un
      // premier segment à 50 s « couvrait » le tampon depuis 0,
      // départ sans voix puis retard). Trou initial non couvert par
      // le script = couverture 0, pas d'activation.
      const coveredUntil = coveredRangesRef.current
        .filter((r) => r.start <= startPos + 2)
        .reduce((mx, r) => Math.max(mx, r.end), 0);
      const readySpanSec = contiguousReadySpanSec(
        allSegments,
        startPos,
        (seg) => hasCachedAudioForSegment(seg, lang, detectedProfile?.speakers),
        (seg) =>
          hasCachedAudioForSegment(seg, lang, detectedProfile?.speakers) ||
          hasFailedAudioForSegment(seg, lang),
        scriptDone ? Number.POSITIVE_INFINITY : coveredUntil
      );
      const settled = allSegments
        .slice(firstIdx)
        .filter((seg) => isSettled(allSegments.indexOf(seg))).length;
      // QUALITÉ > FLEXIBILITÉ (principe Olivier 29/12) : préchargement
      // d'un tampon d'avance avant démarrage, selon difficulté (durée,
      // intervenants). La vidéo ne lit pas sans audio doublé d'avance :
      // démarrer dès la première réplique laissait la vidéo avancer
      // avec l'original pendant que le doublage travaillait derrière,
      // d'où retard et répétitions perçues. La génération continue
      // ensuite devant la lecture ; si l'avance se perd, pause de
      // chargement annoncée (boucle de lecture), jamais l'original seul.
      // Exceptions honnêtes : script terminé, ou tampon atteignant la
      // fin réelle, ou tous les segments restants réglés.
      const bufferTarget = dubDifficulty({
        totalSec,
        speakers: detectedProfile?.speakers ?? [],
        segments: allSegments,
      }).bufferTargetSec;
      // JAMAIS activer sans couverture du début (Kevin cd2cfb1 :
      // trou 75 s, tampon activé malgré le trou, anglais seul au
      // début, voix FR ~3:26 en retard, premier segment répété).
      // Pause tampon jusqu'à ce que l'audio du début soit prêt ;
      // si le trou persiste après régénération ciblée de la tranche
      // de départ, message honnête plus bas, pas d'activation.
      if (startCoverageHoleSec(allSegments, startPos, bufferTarget) > 0) {
        return;
      }
      const allRemainingSettled =
        settled >= allSegments.length - firstIdx && readySpanSec > 0;
      // Le tampon démarre quand l'AUDIO est réellement prêt, jamais
      // sur le seul script (retest Kevin afac979 : tampon affiché,
      // bref anglais seul, vrai départ FR ~3 min, retard ensuite).
      // L'ancien contournement « scriptDone » activait dès la première
      // réplique prête même sans avance audio, puis la lecture
      // butait sur les segments non générés. Seule exception : tout
      // le reste est réglé (vidéo courte / fin atteinte), l'avance
      // maximale possible est alors déjà là.
      const enough =
        firstReadyIdx !== -1 &&
        (readySpanSec >= bufferTarget || allRemainingSettled);
      if (!enough) return;
      // JAMAIS attendre tout le script pour démarrer (retest Kevin
      // 29/12 : préparation jusqu'à la tranche 5/5, 9 segments prêts,
      // puis anglais seul ~2 min). L'ancienne garde « trou de script »
      // bloquait l'activation jusqu'à scriptDone quand le premier
      // segment commençait > 20 s après la position sans couverture
      // depuis la position (tranche initiale sans segment exploitable).
      // On active dès la première réplique prête, à la position exacte
      // de lancement ; si un trou non couvert arrive, la pause de
      // recalage annoncée de la boucle de lecture prend le relais
      // (jamais l'original seul en retard), puis reprise alignée sur
      // le début de la réplique attendue. Mécanique commune à toutes
      // les langues.
      activated = true;
      // Ref synchrone AVANT playVideo : le watchdog (250 ms) lisait
      // dubActiveRef encore faux (effet React en retard) et remettait
      // la vidéo en pause juste après l'activation.
      dubActiveRef.current = true;
      dubModeRef.current = true;
      setDubLoading(false);
      setDubPreparingMore(!scriptDone || readyCount < allSegments.length);
      currentSegIdxRef.current = -1;
      currentSegKeyRef.current = null;
      playedSegsRef.current.clear();
      for (const seg of allSegments) {
        if (seg.endSec <= startPos) {
          playedSegsRef.current.add(playedSegmentKey(seg));
        }
      }
      lastPlayedStartRef.current = startPos;
      lastPlayedEndRef.current = startPos;
      lastTimeRef.current = startPos;
      // À chaque sélection de langue de doublage : sous-titres
      // YouTube présents et piste demandée dans la langue choisie
      // quand YouTube la fournit (script récupéré puis traduit).
      try {
        ytPlayerRef.current?.loadModule?.("captions");
        ytPlayerRef.current?.setOption?.("captions", "track", { languageCode: dubLang });
      } catch {
        // ignore
      }
      applyDucking();
      try {
        // Position EXACTE de lancement, toujours : si le lecteur a
        // dérivé pendant la préparation, les premières répliques
        // prêtes doivent être jouées à leur timecode, pas sautées
        // ni jouées en retard sur l'image.
        ytPlayerRef.current?.seekTo(startPos, true);
        applyDucking();
        ytPlayerRef.current?.playVideo();
        setTimeout(() => applyDucking(), 300);
        setTimeout(() => applyDucking(), 1000);
      } catch {
        // ignore
      }
      setDubActive(true);
      updateProgress();
    };

    // Rafraîchissement périodique pendant la préparation (audit 28/12 :
    // updateProgress n'était appelé que sur événement TTS/tranche, donc
    // pendant une longue génération de script le statut restait figé).
    // Le battement montre l'activité réelle et le temps écoulé ; il
    // s'arrête tout seul quand le run meurt ou quand tout est prêt
    // jusqu'à la fin (100 % uniquement dans ce cas).
    const progressTimer = setInterval(() => {
      if (!alive() || closedRef.current || (quotaTerminal && !activated)) {
        clearInterval(progressTimer);
        return;
      }
      // Le battement continue pendant toute la lecture (préparation
      // terminée ou arrêtée quota comprise) pour que la progression
      // suive la position réelle jusqu'à la fin, 100 % à la fin seule.
      if (activated) {
        let pos = 0;
        try {
          pos = ytPlayerRef.current?.getCurrentTime() ?? 0;
        } catch { /* ignore */ }
        if (totalSec > 0 && pos >= totalSec - 0.5) {
          updateProgress();
          clearInterval(progressTimer);
          return;
        }
      }
      // Réessayer l'activation à chaque battement : une condition
      // devenue vraie sans événement TTS/tranche (couverture, cache)
      // ne doit pas laisser la préparation figée.
      maybeActivate();
      updateProgress();
    }, 1000);

    // Fenêtre de génération : ~15 min autour de la position, rechargée
    // au fil de la lecture. Générer les 755 segments d'un débat d'1 h 51
    // d'emblée épuisait le quota et retardait le démarrage.
    const enqueueWindow = (fromSec: number) => {
      for (const i of prioritizeSegmentIndexes(allSegments, fromSec)) {
        const seg = allSegments[i];
        if (seg.endSec <= fromSec - 30 || seg.startSec > fromSec + 900) continue;
        const key = segmentKey(seg);
        if (!enqueued.has(key)) {
          enqueued.add(key);
          queue.push(key);
        }
      }
    };
    const enqueueAll = () => enqueueWindow(startPos);

    const ttsWorker = async () => {
      while (alive() && !quotaTerminal) {
        // Priorité dynamique : les segments proches de la position
        // courante du lecteur passent devant (pas ceux déjà dépassés).
        try {
          const nowPos = activated
            ? ytPlayerRef.current?.getCurrentTime() ?? startPos
            : startPos;
          if (queue.length > 1) {
            const startOf = (k: string) =>
              allSegments.find((seg) => segmentKey(seg) === k)?.startSec ?? Number.POSITIVE_INFINITY;
            queue.sort((a, b) => {
              const da = startOf(a) < nowPos - 5 ? 1e9 : Math.abs(startOf(a) - nowPos);
              const db = startOf(b) < nowPos - 5 ? 1e9 : Math.abs(startOf(b) - nowPos);
              return da - db;
            });
          }
        } catch { /* ignore */ }
        const key = queue.shift();
        if (key === undefined) {
          // Recharger la fenêtre autour de la position courante
          const nowPos = ytPlayerRef.current?.getCurrentTime() ?? startPos;
          enqueueWindow(nowPos);
          if (queue.length > 0) continue;
          if (quotaTerminal) return;
          if (scriptDone && enqueued.size >= allSegments.length) return;
          if (scriptDone && activated && nowPos > totalSec - 5) return;
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        // Retrouve le segment par identité : les index bougent quand une
        // tranche arrive, l'identité non. Segment supprimé par la
        // normalisation (doublon) : rien à générer.
        const i = allSegments.findIndex((seg) => segmentKey(seg) === key);
        if (i === -1) continue;
        const profile = detectedProfile ?? {
          primaryGender: "male" as const,
          ageGroup: "adult" as const,
          multiSpeaker: false,
          tone: "warm and natural",
          pace: "normal" as const,
        };
        const wasCached = hasCachedAudioForSegment(
          allSegments[i],
          lang,
          profile.speakers
        );
        const url = await getSegmentAudioUrl(i, allSegments, profile, lang);
        if (noteQuotaTerminal()) {
          // Quota pendant la lecture : préparation arrière-plan
          // arrêtée, lecture en cache conservée, état quota affiché
          // (showQuotaStoppedDuringPlayback via noteQuotaTerminal).
          return;
        }
        if (!alive()) return;
        // Un segment déjà en cache était déjà compté dans readyCount
        // initial : ne jamais le compter deux fois (100 % prématuré).
        if (url && !wasCached) readyCount += 1;
        // Démarrage dès la première réplique prête, AVANT la mesure de
        // durée (calibration) : elle ne doit jamais retarder la lecture.
        updateProgress();
        maybeActivate();
        if (url && !wasCached) {
          okAudioCount += 1;
          const realDur = await measureAudioDuration(url);
          if (realDur && allSegments[i]) {
            const winSec = Math.max(1.5, allSegments[i].endSec - allSegments[i].startSec);
            // Vitesse resserrée autour de 1,0 : on préserve le naturel de la voix
            const exactRate = dubVoiceRate(realDur, winSec);
            calibratedRateRef.current.set(dubAudioCacheKey(video.videoId, lang, segmentKey(allSegments[i]), "rate"), exactRate);
          }
        }
        updateProgress();
        maybeActivate();
      }
    };

    try {
      // Bascule de langue : réutiliser les segments déjà générés dans une
      // autre langue (mêmes timecodes, même registre de voix) en traduisant
      // seulement les textes. Régénérer le script en réécoutant la vidéo
      // tranche par tranche échouait sur les vidéos longues (quota/timeout
      // après la première langue, erreur FR->ES reproductible en test live).
      // Voix en parallèle dès maintenant : les segments traduits sont
      // parlés au fil de l'eau, sans attendre la traduction complète.
      const workers = [ttsWorker(), ttsWorker(), ttsWorker(), ttsWorker()];
      const failedTranslateRanges: { start: number; end: number }[] = [];
      // Réutilisation même si un cache partiel existe dans la langue cible
      // (cause racine retest 28/12 : cache partiel -> réutilisation sautée
      // -> régénération complète du script -> erreur quota). On traduit
      // les segments source non couverts et on fusionne (déduplication
      // par la normalisation).
      if (!scriptDone) {
        const sourceEntry = [...segmentsByLangRef.current.entries()].find(
          ([key, entry]) => {
            const otherLang = dubLangFromCacheKey(key);
            return otherLang !== null && otherLang !== lang && entry.segments.length > 0;
          }
        );
        if (sourceEntry) {
          const sourceSegs = [...sourceEntry[1].segments].sort(
            (a, b) => a.startSec - b.startSec
          );
          const batches: DubSegment[][] = [];
          for (let i = 0; i < sourceSegs.length; i += 8) {
            batches.push(sourceSegs.slice(i, i + 8));
          }
          // Lots proches de la position courante d'abord : activation rapide.
          batches.sort((a, b) => {
            const da = a[a.length - 1].endSec < startPos ? 1e9 + a[0].startSec : Math.abs(a[0].startSec - startPos);
            const db = b[b.length - 1].endSec < startPos ? 1e9 + b[0].startSec : Math.abs(b[0].startSec - startPos);
            return da - db;
          });
          const translated: DubSegment[] = [...allSegments];
          let batchIdx = 0;
          const publishTranslated = () => {
            if (translated.length === 0) return;
            allSegments = cleanCachedDubSegments(translated);
            // Segments réutilisés/traduits = script connu jusqu'à leur
            // fin : sans cela, le trou avant la première réplique
            // (> 20 s) refusait l'activation indéfiniment alors que
            // le tampon était prêt (95 % figé > 5 min au retest).
            const maxEnd = allSegments.reduce(
              (mx, seg) => Math.max(mx, seg.endSec),
              0
            );
            const minStart = allSegments.reduce(
              (mn, seg) => Math.min(mn, seg.startSec),
              Number.POSITIVE_INFINITY
            );
            if (maxEnd > 0 && Number.isFinite(minStart)) {
              // Couverture depuis le premier segment réel seulement :
              // déclarer depuis 0 masquait un trou de début (cd2cfb1).
              coveredRangesRef.current = [
                ...coveredRangesRef.current,
                { start: minStart, end: maxEnd },
              ];
            }
            // Ne pas retraduire ce qui est déjà couvert dans la cible
            void 0;
            setDubSegments(allSegments);
            segmentsByLangRef.current.set(dubSegmentsCacheKey(video.videoId, lang), {
              segments: allSegments,
              profile: detectedProfile,
              complete: false,
            });
            enqueueAll();
            updateProgress();
            maybeActivate();
          };
          const coveredStarts = new Set(
            allSegments.map((seg) => Math.round(seg.startSec))
          );
          const translateWorker = async () => {
            while (alive() && !quotaTerminal && batchIdx < batches.length) {
              activityLabel = `traduction ${Math.min(batchIdx + 1, batches.length)}/${batches.length}`;
              const rawBatch = batches[batchIdx++];
              const batch = rawBatch.filter(
                (seg) => !coveredStarts.has(Math.round(seg.startSec))
              );
              if (batch.length === 0) continue;
              try {
                const res = await fetch("/api/dubbing/translate-batch", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    batch: batch.map((seg) => ({
                      startSec: seg.startSec,
                      endSec: seg.endSec,
                      text: seg.text,
                    })),
                    targetLang: lang,
                    primaryGender: detectedProfile?.primaryGender,
                    ageGroup: detectedProfile?.ageGroup,
                  }),
                });
                if (!res.ok) {
                  try {
                    const j = (await res.clone().json()) as { reason?: string };
                    noteDubFailureReason(j.reason);
                  } catch { /* ignore */ }
                  // Retry unique après pause, sauf quota épuisé :
                  // réessayer brûlerait les crédits gratuits.
                  if (lastDubFailureRef.current === "quota_daily") {
                    noteQuotaTerminal();
                    batchIdx = batches.length;
                    failedTranslateRanges.push({
                      start: batch[0].startSec,
                      end: batch[batch.length - 1].endSec,
                    });
                    continue;
                  }
                  await new Promise((r) => setTimeout(r, 1500));
                  if (!alive()) return;
                  const retry = await fetch("/api/dubbing/translate-batch", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      batch: batch.map((seg) => ({
                        startSec: seg.startSec,
                        endSec: seg.endSec,
                        text: seg.text,
                      })),
                      targetLang: lang,
                      primaryGender: detectedProfile?.primaryGender,
                      ageGroup: detectedProfile?.ageGroup,
                    }),
                  }).catch(() => null);
                  if (!retry?.ok) {
                    failedTranslateRanges.push({
                      start: batch[0].startSec,
                      end: batch[batch.length - 1].endSec,
                    });
                    continue;
                  }
                  const retryJson = (await retry.json()) as {
                    segments?: { startSec: number; endSec: number; text: string }[];
                  };
                  const retryOut = retryJson.segments ?? [];
                  retryOut.forEach((seg, i) => {
                    const src = batch[i];
                    if (!src || !seg.text?.trim()) return;
                    const text = dedupeRepeatedPhrases(seg.text.trim());
                    if (isGenericDubText(text)) return;
                    if (
                      text.trim().toLowerCase() === src.text.trim().toLowerCase()
                    )
                      return;
                    translated.push({ ...src, startSec: src.startSec, endSec: src.endSec, text });
                  });
                  publishTranslated();
                  continue;
                }
                const json = (await res.json()) as {
                  segments?: { startSec: number; endSec: number; text: string }[];
                };
                const out = json.segments ?? [];
                if (out.length === 0) {
                  failedTranslateRanges.push({
                    start: batch[0].startSec,
                    end: batch[batch.length - 1].endSec,
                  });
                  continue;
                }
                // Le fallback serveur renvoie le texte source tel quel :
                // ne jamais le faire parler dans la nouvelle langue.
                const identical = out.filter(
                  (seg, i) =>
                    seg.text.trim().toLowerCase() ===
                    (batch[i]?.text ?? "").trim().toLowerCase()
                ).length;
                if (identical / out.length > 0.8) {
                  failedTranslateRanges.push({
                    start: batch[0].startSec,
                    end: batch[batch.length - 1].endSec,
                  });
                  continue;
                }
                out.forEach((seg, i) => {
                  const src = batch[i];
                  if (!src || !seg.text?.trim()) return;
                  const text = dedupeRepeatedPhrases(seg.text.trim());
                  if (isGenericDubText(text)) return;
                  translated.push({
                    ...src,
                    startSec: src.startSec,
                    endSec: src.endSec,
                    text,
                  });
                });
                publishTranslated();
              } catch {
                failedTranslateRanges.push({
                  start: batch[0].startSec,
                  end: batch[batch.length - 1].endSec,
                });
              }
            }
          };
          await Promise.all([translateWorker(), translateWorker(), translateWorker()]);
          if (!alive()) return;
          if (translated.length > 0) {
            publishTranslated();
            // Réutilisation partielle acceptée : les plages en échec
            // seront régénérées par tranches de script, sans erreur
            // ni remise à zéro (retest bascule pendant préparation).
            scriptDone =
              failedTranslateRanges.length === 0 && Boolean(sourceEntry[1].complete);
            dubScriptDoneRef.current = scriptDone;
            if (scriptDone) coveredRangesRef.current = [{ start: 0, end: totalSec }];
            if (!detectedProfile && sourceEntry[1].profile) {
              detectedProfile = sourceEntry[1].profile;
            }
          }
        }
      }
      if (allSegments.length > 0) {
        setDubSegments(allSegments);
        if (detectedProfile) setSpeakerProfile(detectedProfile);
        enqueueAll();
        updateProgress();
      }

      // Tranches prioritaires : celle de la position courante d'abord, puis
      // la suite, puis le début. Partir de 0 sur une vidéo longue retardait
      // l'activation et faisait échouer la bascule de langue loin du début.
      const firstChunk = Math.min(
        totalChunks - 1,
        Math.max(0, Math.floor(startPos / chunkLen))
      );
      const chunkOrder = [
        ...Array.from({ length: totalChunks - firstChunk }, (_, i) => firstChunk + i),
        ...Array.from({ length: firstChunk }, (_, i) => i),
      ];
      const subsetMode =
        failedTranslateRanges.length > 0 && allSegments.length > 0;
      const maxSegEndNow = allSegments.reduce(
        (mx, seg) => Math.max(mx, seg.endSec),
        0
      );
      const startHoleNow =
        allSegments.length > 0
          ? startCoverageHoleSec(
              allSegments,
              startPos,
              dubBufferTargetSec(
                totalSec,
                detectedProfile?.speakers?.length ?? (detectedProfile?.multiSpeaker ? 2 : 1)
              )
            )
          : 0;
      let chunksToGenerate = subsetMode
        ? chunkOrder.filter((c) =>
            failedTranslateRanges.some(
              (r) => r.start < (c + 1) * chunkLen && r.end > c * chunkLen
            )
          )
        : allSegments.length > 0 && maxSegEndNow < totalSec - 20
          ? // Script partiel (cache tronqué) : régénérer uniquement les
            // tranches du trou (avec chevauchement de contexte), quota
            // gratuit préservé, au lieu de tout régénérer ou d'abandonner.
            chunkOrder.filter((c) => (c + 1) * chunkLen > maxSegEndNow + 5)
          : chunkOrder;
      // Trou de début : régénération CIBLÉE de la tranche de départ
      // en premier, toujours. Cause cd2cfb1 : la logique ci-dessus ne
      // régénérait que la queue (maxSegEnd) ou les plages de traduction
      // en échec ; un cache avec segments plus loin mais rien au début
      // excluait la tranche 0, le trou de 75 s n'était jamais réparé.
      if (startHoleNow > 0 && !chunksToGenerate.includes(firstChunk)) {
        chunksToGenerate = [firstChunk, ...chunksToGenerate];
      } else if (startHoleNow > 0) {
        chunksToGenerate = [
          firstChunk,
          ...chunksToGenerate.filter((c) => c !== firstChunk),
        ];
      }
      // Génération continue jusqu'à la fin RÉELLE de la vidéo : les
      // tranches en échec (quota transitoire…) sont retentées en
      // arrière-plan pendant la lecture, jamais abandonnées en silence
      // avec un script faussement « complet » (retour Olivier 28/12 :
      // 100 % avant la fin, puis vide doublé).
      // Première tranche PLUS PETITE ciblée début (Kevin 18e4f86 :
      // tranche 0 de 120 s, modèle recevant la vidéo entière, début
      // sauté systématiquement malgré la seconde analyse identique).
      // Fenêtre de démarrage de 30 s d'abord, puis le reste de la
      // tranche : le modèle n'a que le début à décrire, et un échec
      // du début est connu vite, sans générer toutes les tranches.
      type ChunkWindow = { c: number; start: number; end: number; focusStart: boolean };
      const chunkWindows: ChunkWindow[] = [];
      for (const c of chunksToGenerate) {
        const wStart = c * chunkLen;
        const wEnd = Math.min(totalSec, (c + 1) * chunkLen);
        if (c === firstChunk && wEnd - Math.max(wStart, Math.floor(startPos)) > 45) {
          const focusEnd = Math.min(wEnd, Math.max(wStart, Math.floor(startPos)) + 30);
          chunkWindows.push({ c, start: wStart, end: focusEnd, focusStart: true });
          chunkWindows.push({ c, start: focusEnd, end: wEnd, focusStart: false });
        } else {
          chunkWindows.push({ c, start: wStart, end: wEnd, focusStart: c === firstChunk });
        }
      }
      let pendingChunks: ChunkWindow[] = chunkWindows;
      for (
        let round = 0;
        round < 4 && pendingChunks.length > 0 && !scriptDone && !quotaTerminal;
        round++
      ) {
        if (round > 0) {
          setDubPreparingMore(true);
          setDubStatusText(
            `${t.dubPreparingTitle} (${lang.toUpperCase()}) · arrière-plan`
          );
          await new Promise((r) => setTimeout(r, 4000 * round));
          if (!alive()) return;
        }
        const stillFailed: ChunkWindow[] = [];
        for (const win of pendingChunks) {
        const c = win.c;
        if (scriptDone || quotaTerminal) break;
        if (!alive()) return;
        const start = win.start;
        const end = win.end;
        // Échec rapide AVANT les tranches suivantes : fenêtre de
        // démarrage tentée (round 0), trou persistant, pas d'échec
        // réseau/quota sur cette fenêtre -> message honnête tout de
        // suite, sans générer le reste (Kevin 18e4f86, 90 % figé).
        if (
          round === 0 &&
          !win.focusStart &&
          !activated &&
          !quotaTerminal &&
          chunkWindows.some((w) => w.focusStart) &&
          !stillFailed.some((w) => w.focusStart) &&
          allSegments.length > 0 &&
          startCoverageHoleSec(
            allSegments,
            startPos,
            dubBufferTargetSec(
              totalSec,
              detectedProfile?.speakers?.length ?? (detectedProfile?.multiSpeaker ? 2 : 1)
            )
          ) > 0
        ) {
          startHoleFailed = true;
          throw new Error(getDict(lang).dubStartCoverageMsg);
        }
        activityLabel = win.focusStart
          ? `début ${Math.round(start)}-${Math.round(end)}s`
          : `tranche ${c + 1}/${totalChunks}`;
        updateProgress();
        // Retry silencieux une fois par tranche avant d'abandonner.
        let res: Response | null = null;
        for (let tryChunk = 0; tryChunk < 2; tryChunk++) {
          try {
            res = await fetch("/api/dubbing/script", {
              method: "POST",
              // Timeout client : jamais une préparation figée sans fin.
              signal: AbortSignal.timeout(win.focusStart ? 60000 : 70000),
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                videoId: video.videoId,
                title: video.originalTitle,
                durationLabel: totalLabel,
                targetLang: lang,
                chunkStartSec: start,
                chunkEndSec: end,
                focusStart: win.focusStart,
                speakerProfile: detectedProfile ?? undefined,
                speakers: detectedProfile?.speakers ?? undefined,
              }),
            });
          } catch {
            res = null;
            if (!lastDubFailureRef.current) lastDubFailureRef.current = "network";
          }
          if (!alive()) return;
          if (res?.ok) break;
          if (res && !res.ok) {
            try {
              const j = (await res.clone().json()) as { reason?: string };
              noteDubFailureReason(j.reason);
            } catch { /* ignore */ }
            if (currentDubFailure() === "quota_daily") { noteQuotaTerminal(); break; }
          }
          if (quotaTerminal) break;
          if (tryChunk === 0) await new Promise((r) => setTimeout(r, 1200));
        }
        if (!res) {
          // Une tranche en échec ne tue plus tout le doublage : on essaie
          // les suivantes, l'erreur ne vient que si rien n'aboutit.
          stillFailed.push(win);
          continue;
        }
        if (!alive()) return;
        if (res.ok) {
          const json = (await res.json()) as {
            segments?: DubSegment[];
            speakerProfile?: SpeakerProfile;
            speakers?: DubSpeaker[];
            noSpeech?: boolean;
          };
          // Couverture HONNÊTE (retest Kevin 29/12 : continuité rompue
          // ~2:30, anglais seul curseur 12, bannière figée) : une
          // tranche OK ne couvre que jusqu'au dernier segment RÉEL
          // reçu, pas toute la fenêtre. Marquer [start,end] d'office
          // déclarait le script complet alors que les segments
          // s'arrêtaient bien avant : ni pause de recalage, ni reprise,
          // l'original seul en silence. noSpeech explicite = fenêtre
          // entière couverte (silence confirmé par le serveur strict).
          const chunkSegs = Array.isArray(json.segments) ? json.segments : [];
          const chunkCoveredEnd = json.noSpeech
            ? end
            : chunkSegs.reduce((mx, seg) => Math.max(mx, seg.endSec), start);
          // Couverture depuis le premier segment RÉEL de la tranche,
          // pas depuis son début : une tranche 0 dont le premier
          // segment est à 75 s ne couvre pas 0-75 (Kevin cd2cfb1,
          // c'est ce faux « couvert » qui laissait le tampon activer).
          const chunkCoveredStart = json.noSpeech
            ? start
            : chunkSegs.reduce(
                (mn, seg) => Math.min(mn, seg.startSec),
                Number.POSITIVE_INFINITY
              );
          if (
            chunkCoveredEnd > start &&
            Number.isFinite(chunkCoveredStart) &&
            chunkCoveredEnd > chunkCoveredStart
          ) {
            coveredRangesRef.current.push({
              start: Math.max(start, chunkCoveredStart),
              end: Math.min(end, chunkCoveredEnd),
            });
          }
          if (json.noSpeech) {
            // Tranche sans parole (musique seule…) : on continue les
            // autres tranches, sans faux badge ni faux doublage.
            noSpeechChunkSet.add(c);
            continue;
          }
          if (json.speakerProfile) {
            // Le registre des intervenants grandit au fil des tranches :
            // on garde toujours la version la plus récente (voix stables).
            // Sauf registre verrouillé (hérité d'une autre langue) : même
            // nombre de voix pour la même vidéo, quelle que soit la langue.
            sharedRegistry = mergeSpeakers(
              sharedRegistry,
              json.speakers ?? json.speakerProfile.speakers ?? []
            );
            detectedProfile = {
              ...json.speakerProfile,
              speakers: sharedRegistry,
            };
            if (detectedProfile.speakers?.length) {
              sharedProfileRef.current = detectedProfile;
            }
            setSpeakerProfile(detectedProfile);
          }
          if (Array.isArray(json.segments) && json.segments.length > 0) {
            // Anti-répétition à la frontière de tranche : la dernière
            // réplique d'une tranche ne doit pas revenir en tête de la suivante.
            const extended = extendRegistryWithSegments(json.segments, sharedRegistry);
            sharedRegistry = extended.registry;
            if (detectedProfile) {
              detectedProfile = { ...detectedProfile, speakers: sharedRegistry };
              sharedProfileRef.current = detectedProfile;
              setSpeakerProfile(detectedProfile);
            }
            const freshSegments = filterAdjacentDuplicates(
              allSegments,
              filterGenericSegments(extended.segments).map((seg) => ({
                ...seg,
                text: dedupeRepeatedPhrases(seg.text),
              }))
            );
            // Normalisation anti-répétition : doublons chevauchants du
            // script supprimés, ordre strict, aucun chevauchement.
            // Remplacement autoritaire de la fenêtre de tranche,
            // jamais union avec les anciens segments (répétitions
            // du début, Kevin 29/12).
            allSegments = replaceChunkSegments(
              allSegments,
              freshSegments,
              start,
              end
            );
            setDubSegments(allSegments);
            // Sauvegarde partielle continue : une bascule de langue
            // pendant la préparation réutilise tout ce qui existe déjà.
            segmentsByLangRef.current.set(dubSegmentsCacheKey(video.videoId, lang), {
              segments: allSegments,
              profile: detectedProfile,
              complete: false,
            });
            enqueueAll();
            updateProgress();
            maybeActivate();
          }
        } else {
          stillFailed.push(win);
          // Échecs répétés sans aucun segment : inutile d'épuiser le quota
          // sur toutes les tranches d'une vidéo longue.
          if (allSegments.length === 0 && stillFailed.length >= 3) break;
        }
        }
        // ÉCHEC RAPIDE du début (Kevin 18e4f86 : 90 % figé pendant
        // que toutes les tranches se généraient, message seulement à
        // la fin, voix jamais démarrée). Si la fenêtre de démarrage
        // a été tentée et que le trou persiste, on s'arrête tout de
        // suite avec le message honnête, sans brûler quota ni temps
        // sur les tranches suivantes.
        if (
          round === 0 &&
          !activated &&
          !quotaTerminal &&
          chunkWindows.some((w) => w.focusStart) &&
          allSegments.length > 0 &&
          startCoverageHoleSec(
            allSegments,
            startPos,
            dubBufferTargetSec(
              totalSec,
              detectedProfile?.speakers?.length ?? (detectedProfile?.multiSpeaker ? 2 : 1)
            )
          ) > 0 &&
          // seulement si la fenêtre de démarrage n'est pas en échec
          // réseau/quota transitoire (sinon les rounds la retentent)
          !stillFailed.some((w) => w.focusStart)
        ) {
          startHoleFailed = true;
          throw new Error(getDict(lang).dubStartCoverageMsg);
        }
        pendingChunks = stillFailed;
        if (allSegments.length === 0 && pendingChunks.length >= 3) break;
      }
      const failedChunks = scriptDone ? 0 : pendingChunks.length;
      // Script « terminé » UNIQUEMENT si toutes les tranches jusqu'à la
      // fin de la vidéo sont couvertes. Sinon : statut honnête, cache
      // non marqué complet, pause de recalage annoncée à l'approche du
      // trou plutôt qu'un vide silencieux définitif.
      // Couverture RÉELLE fusionnée : les rounds de retry repoussent
      // les mêmes plages, une somme brute gonflait la couverture et
      // pouvait déclarer « terminé » une vidéo à peine analysée.
      const mergedCovered = [...coveredRangesRef.current]
        .map((r) => ({
          start: Math.max(0, Math.min(r.start, totalSec)),
          end: Math.max(0, Math.min(r.end, totalSec)),
        }))
        .filter((r) => r.end > r.start)
        .sort((a, b) => a.start - b.start)
        .reduce<{ start: number; end: number }[]>((acc, r) => {
          const last = acc[acc.length - 1];
          if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
          else acc.push({ ...r });
          return acc;
        }, []);
      const coveredSec = mergedCovered.reduce(
        (acc, r) => acc + (r.end - r.start),
        0
      );
      if (!scriptDone) {
        // Plus de raccourci « aucun segment = terminé » : c'est lui qui
        // transformait une seule tranche noSpeech (Kevin, départ 1:03,
        // tranche 2/5) en verdict sur toute la vidéo.
        const segMaxEnd = allSegments.reduce(
          (mx, seg) => Math.max(mx, seg.endSec),
          0
        );
        scriptDone =
          failedChunks === 0 &&
          (subsetMode ||
            segMaxEnd >= totalSec - 20 ||
            noSpeechChunkSet.size === totalChunks);
      }
      dubScriptDoneRef.current = scriptDone;
      if (scriptDone) activityLabel = "";
      if (!alive()) return;
      if (
        allSegments.length === 0 &&
        noSpeechChunkSet.size === totalChunks &&
        failedChunks === 0 &&
        coveredSec >= totalSec - 1 &&
        !quotaTerminal &&
        !lastDubFailureRef.current
      ) {
        // Aucune parole dans toute la vidéo : message honnête, pas de
        // doublage fantôme, volume d'origine restauré, pas de retry.
        setDubSegments([]);
        setSpeakerProfile(null);
        showDubError(getDict(lang).dubNoSpeechMsg, lang);
        setDubLoading(false);
        setDubPreparingMore(false);
        keepUserVolumeLevel();
        // Jamais de pause définitive silencieuse : la vidéo reprend.
        if (!closedRef.current) {
          try { ytPlayerRef.current?.playVideo(); } catch { /* ignore */ }
        }
        await Promise.all(workers);
        return;
      }
      if (noteQuotaTerminal() && !activated) throw new Error(dubFailureMessage(lang));
      if (allSegments.length === 0) throw new Error(getDict(lang).dubErrorMsg);
      // Trou de début persistant après régénération ciblée de la
      // tranche de départ : ne jamais activer dans l'anglais seul
      // (Kevin cd2cfb1). Message honnête + Réessayer, vidéo en pause
      // à la position de lancement, cache conservé.
      if (
        !activated &&
        chunksToGenerate.includes(firstChunk) &&
        startCoverageHoleSec(
          allSegments,
          startPos,
          dubBufferTargetSec(
            totalSec,
            detectedProfile?.speakers?.length ?? (detectedProfile?.multiSpeaker ? 2 : 1)
          )
        ) > 0
      ) {
        startHoleFailed = true;
        throw new Error(getDict(lang).dubStartCoverageMsg);
      }

      const finalProfile: SpeakerProfile = detectedProfile ?? {
        primaryGender: "male",
        ageGroup: "adult",
        multiSpeaker: false,
        tone: "warm and natural",
        pace: "normal",
      };
      detectedProfile = finalProfile;
      if (finalProfile.speakers?.length) {
        sharedProfileRef.current = {
          ...finalProfile,
          speakers: mergeSpeakers(sharedRegistry, finalProfile.speakers),
        };
      }
      setSpeakerProfile(finalProfile);
      segmentsByLangRef.current.set(dubSegmentsCacheKey(video.videoId, lang), {
        segments: allSegments,
        profile: finalProfile,
        // Jamais « complet » si des tranches manquent : une relance
        // régénérera les trous au lieu de servir un script tronqué.
        complete: scriptDone,
      });
      if (!scriptDone && !quotaTerminal) {
        setDubPreparingMore(true);
        setDubStatusText(
          `${t.dubPreparingTitle} (${lang.toUpperCase()}) · arrière-plan`
        );
      }
      updateProgress();
      maybeActivate();

      if (scriptDone && !quotaTerminal) {
        await Promise.all(workers);
      } else {
        // Les voix continuent en arrière-plan pendant la lecture ;
        // ne pas bloquer ici, la progression reste honnête (< 100 %).
        void Promise.all(workers).catch(() => {});
      }
      if (!alive()) return;
      updateProgress();
      maybeActivate();
      if (noteQuotaTerminal() && !activated) throw new Error(dubFailureMessage(lang));
      if (!activated) {
        // Jamais de retour silencieux au bouton Doubler (retest 28/12 :
        // préparation à 90 %, tranches avancées, puis rien, aucun
        // message). Sans activation, on remonte la raison honnête
        // (quota/réseau/générique) avec Réessayer ; le cache segments
        // et audio est conservé pour une relance économe en quota.
        throw new Error(dubFailureMessage(lang));
      }
      if (quotaTerminal) {
        showQuotaStoppedDuringPlayback();
      } else {
        setDubPreparingMore(!scriptDone);
      }
      switchFallbackRef.current = null;
    } catch (e) {
      if (alive() && !activated && noteQuotaTerminal()) {
        // Sortie terminale quota : battement arrêté, run clos (workers
        // stoppés par quotaTerminal + runId), overlay fermé, message
        // honnête + Réessayer visible, cache conservé, aucun retry
        // automatique. Les échecs TTS mémorisés sont purgés pour que
        // la relance manuelle puisse régénérer ce qui manquait.
        clearInterval(progressTimer);
        failedAudioRef.current.clear();
        showDubError(dubFailureMessage(lang), lang);
        setDubLoading(false);
        setDubPreparingMore(false);
        setDubProgress(0);
        setDubStatusText("");
        dubModeRef.current = false;
        keepUserVolumeLevel();
        dubRunRef.current += 1;
        if (!closedRef.current) {
          try {
            keepUserVolumeLevel();
            ytPlayerRef.current?.playVideo();
            applyDucking();
            setTimeout(() => applyDucking(), 250);
            setTimeout(() => applyDucking(), 1000);
          } catch { /* ignore */ }
        }
      } else if (alive() && !activated && startHoleFailed) {
        // Trou de début persistant : message honnête, vidéo EN PAUSE
        // à la position de lancement (jamais relancée dans l'anglais
        // seul), aucun retry automatique, Réessayer manuel visible.
        dubRunRef.current += 1;
        showDubError(getDict(lang).dubStartCoverageMsg, lang);
        dubModeRef.current = false;
        keepUserVolumeLevel();
        if (!closedRef.current) {
          try {
            ytPlayerRef.current?.seekTo(startPos, true);
            ytPlayerRef.current?.pauseVideo();
          } catch { /* ignore */ }
        }
      } else if (alive() && !activated) {
        if (
          attempt === 0 &&
          okAudioCount === 0 &&
          !switchFallbackRef.current &&
          currentDubFailure() !== "quota_daily" &&
          currentDubFailure() !== "permission"
        ) {
          // Purger les échecs TTS mémorisés pour repartir proprement
          failedAudioRef.current.clear();
          // Retry automatique silencieux, une fois, avant l'erreur.
          await startDubbing(lang, 1, startPos);
          return;
        }
        if (allSegments.length > 0 && !switchFallbackRef.current) {
          // Segments en cache mais aucune activation : message honnête
          // visible + Réessayer, jamais un statut caché derrière
          // l'overlay disparu (cause prouvée du retour silencieux).
          maybeActivate();
          if (!activated) {
            // Clore ce run : les workers d'arrière-plan ne doivent pas
            // réactiver le doublage après l'erreur affichée.
            dubRunRef.current += 1;
            showDubError(dubFailureMessage(lang), lang);
            dubModeRef.current = false;
            keepUserVolumeLevel();
            if (!closedRef.current) {
              try {
                ytPlayerRef.current?.playVideo();
                setTimeout(() => applyDucking(), 250);
                setTimeout(() => applyDucking(), 1000);
              } catch { /* ignore */ }
            }
          }
        } else if (switchFallbackRef.current) {
          // Bascule échouée : restaurer l'ancienne langue, la position
          // et le ducking. Le doublage en cours n'est jamais perdu.
          const fb = switchFallbackRef.current;
          switchFallbackRef.current = null;
          setDubLang(fb.lang);
          dubLangRef.current = fb.lang;
          setDubSegments(fb.segments);
          setSpeakerProfile(fb.profile);
          playedSegsRef.current.clear();
          spokenRef.current = [];
          for (const seg of fb.segments) {
            if (seg.endSec <= fb.position) {
              playedSegsRef.current.add(playedSegmentKey(seg));
            }
          }
          lastPlayedStartRef.current = fb.position;
          lastPlayedEndRef.current = fb.position;
          lastTimeRef.current = fb.position;
          dubModeRef.current = true;
          dubActiveRef.current = true;
          setDubLoading(false);
          setDubActive(true);
          showDubError(
            getDict(lang).dubSwitchKeptMsg
              .replace("{to}", lang.toUpperCase())
              .replace("{from}", fb.lang.toUpperCase()),
            lang
          );
          try {
            ytPlayerRef.current?.seekTo(fb.position, true);
            applyDucking();
            ytPlayerRef.current?.playVideo();
            setTimeout(() => applyDucking(), 300);
          } catch { /* ignore */ }
        } else {
          dubRunRef.current += 1;
          showDubError(
            lastDubFailureRef.current
              ? dubFailureMessage(lang)
              : e instanceof Error
                ? e.message
                : getDict(lang).dubErrorMsg,
            lang
          );
          dubModeRef.current = false;
          keepUserVolumeLevel();
          // Échec de préparation : message honnête + vidéo relancée +
          // bouton Réessayer, jamais une pause définitive à 0:03
          // sans reprise (retest historique 28/12).
          if (!closedRef.current) {
            try {
              ytPlayerRef.current?.playVideo();
              // Le play peut réactiver le son : réappliquer exactement
              // le niveau du curseur (0 reste 0, fragments audibles).
              setTimeout(() => applyDucking(), 250);
              setTimeout(() => applyDucking(), 1000);
            } catch { /* ignore */ }
          }
        }
      }
    } finally {
      if (!activated) {
        // Run terminé sans activation : arrêter le battement de ce run
        // (il continuait à mettre à jour un statut invisible) et
        // sortir de l'overlay. Le message d'erreur, lui, reste visible.
        clearInterval(progressTimer);
        if (alive()) {
          setDubLoading(false);
          setDubPreparingMore(false);
        }
      }
    }
  }

  // Chargement Fiche IA
  useEffect(() => {
    let cancelled = false;
    setLoadingStudy(true);
    setStudy(null);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }

    (async () => {
      try {
        const res = await fetch("/api/video-study", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            videoId: video.videoId,
            title: video.translatedTitle,
            originalTitle: video.originalTitle,
            channelTitle: video.channelTitle,
            aiSummary: video.aiSummary,
            sentimentReason: video.sentimentReason,
            targetLang: activeLang,
            query,
            topComments: video.topCommentsSample,
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as StudyGuide;
          if (!cancelled) setStudy(json);
        }
      } catch {
        // silencieux
      } finally {
        if (!cancelled) setLoadingStudy(false);
      }
    })();

    return () => {
      cancelled = true;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [video, activeLang, query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /**
   * Change UNIQUEMENT la langue de doublage.
   * Ne touche ni à la langue d'interface/recherche, ni au lecteur YouTube,
   * ni à la position de lecture. Le cache audio et les segments de chaque
   * langue sont conservés pour une reprise instantanée au retour.
   */
  function handleSwitchDubLang(next: string) {
    if (next === dubLang) return;
    const wasDubbing = dubActive || dubLoading;
    const prevEntry = segmentsByLangRef.current.get(dubSegmentsCacheKey(video.videoId, dubLang));
    const mergedPrev = cleanCachedDubSegments([
      ...(prevEntry?.segments ?? []),
      ...dubSegments,
    ]);
    if (mergedPrev.length > 0) {
      segmentsByLangRef.current.set(dubSegmentsCacheKey(video.videoId, dubLang), {
        segments: mergedPrev,
        profile: speakerProfile ?? prevEntry?.profile ?? null,
        complete: prevEntry?.complete ?? false,
      });
    }
    if (wasDubbing && mergedPrev.length > 0) {
      let position = 0;
      try {
        position = ytPlayerRef.current?.getCurrentTime() ?? 0;
      } catch { /* ignore */ }
      switchFallbackRef.current = {
        lang: dubLang,
        segments: mergedPrev,
        profile: speakerProfile ?? prevEntry?.profile ?? null,
        position,
      };
    }
    if (speakerProfile?.speakers?.length && !sharedProfileRef.current) {
      sharedProfileRef.current = speakerProfile;
    }
    // Ducking MAINTENU pendant la préparation : pas de retour brutal de
    // l'original plein volume (test live FR->ES).
    stopDubbing(false);
    if (wasDubbing) applyDucking();
    setDubLang(next);
    dubLangRef.current = next;
    const cached = segmentsByLangRef.current.get(dubSegmentsCacheKey(video.videoId, next));
    const cleanedCached = cached ? cleanCachedDubSegments(cached.segments) : [];
    if (cached) {
      segmentsByLangRef.current.set(dubSegmentsCacheKey(video.videoId, next), {
        segments: cleanedCached,
        profile: cached.profile,
        complete: cached.complete,
      });
    }
    setDubSegments(cleanedCached);
    setSpeakerProfile(cached?.profile ?? sharedProfileRef.current);
    setDubError(null);
    // Relance automatique dans la nouvelle langue, à la position courante :
    // l'utilisateur n'a pas à recliquer « Doubler ».
    if (wasDubbing) {
      void startDubbing(next, 0);
    }
  }

  function toggleAudioSummary() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const text = study?.voiceScript || `${video.translatedTitle}. ${video.aiSummary}`;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = SPEECH_LOCALE[activeLang] ?? "fr-FR";
    utter.rate = 1.02;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    setSpeaking(true);
  }


  /**
   * Export PREMIUM de la piste audio doublée (WAV synchronisé).
   * On exporte uniquement l'audio généré par Viraltor, assemblé aux bons
   * timecodes avec silences préservés et volume du curseur Doublage appliqué.
   * La vidéo YouTube n'est ni téléchargée ni remuxée (conditions YouTube +
   * droits d'auteur) : voir docs/dubbing-pro-and-voice-plan.md.
   * Point d'accroche future barrière premium : vérifier l'abonnement ici
   * (et côté serveur) avant l'export — pas de faux paywall en attendant.
   */
  async function exportDubbedAudio() {
    if (exportingDub || dubSegments.length === 0) return;
    setExportingDub(true);
    setExportDubMsg(null);
    try {
      // EXACTEMENT ce qui est en lecture (retour Olivier 28/12) : mêmes
      // segments nettoyés que la lecture, et uniquement l'audio déjà dans
      // le cache de lecture — aucune régénération TTS (voix/contenu
      // différents et quota gratuit consommé). Les segments pas encore
      // générés sont signalés comme export partiel, pas inventés.
      const segments = cleanCachedDubSegments(dubSegments).filter(
        (seg) => !isGenericDubText(seg.text)
      );
      const urls = new Map<number, string>();
      segments.forEach((seg, i) => {
        const cached = cachedAudioUrlForSegment(seg, dubLang, speakerProfile?.speakers);
        if (cached) urls.set(i, cached);
      });

      // Durée exacte de la vidéo : lecteur YouTube d'abord, libellé sinon.
      // Jamais de plancher artificiel (un short de 53 s exportait 60 s).
      let totalSec = 0;
      try {
        totalSec = ytPlayerRef.current?.getDuration?.() ?? 0;
      } catch { /* ignore */ }
      if (!Number.isFinite(totalSec) || totalSec <= 0) {
        totalSec = parseTimestampToSeconds(video.durationLabel || "");
      }
      const plan = planDubExport(segments, new Set(urls.keys()), totalSec);
      if (plan.readyIndexes.length === 0) throw new Error(getDict(dubLangRef.current).dubErrorMsg);

      const sampleRate = 24000;
      const offline = new OfflineAudioContext(
        1,
        Math.ceil(plan.totalDurationSec * sampleRate),
        sampleRate
      );
      const gain = offline.createGain();
      gain.gain.value = dubVolumeRef.current / 100;
      gain.connect(offline.destination);
      const decodeCtx = new AudioContext();
      try {
        for (const i of plan.readyIndexes) {
          const seg = segments[i];
          const res = await fetch(urls.get(i) as string);
          const audioBuffer = await decodeCtx.decodeAudioData(await res.arrayBuffer());
          const source = offline.createBufferSource();
          source.buffer = audioBuffer;
          source.playbackRate.value =
            calibratedRateRef.current.get(dubAudioCacheKey(video.videoId, dubLang, segmentKey(seg), "rate")) ??
            exportPlaybackRate(audioBuffer.duration, seg.endSec - seg.startSec);
          source.connect(gain);
          source.start(Math.max(0, seg.startSec));
        }
      } finally {
        void decodeCtx.close().catch(() => {});
      }
      const rendered = await offline.startRendering();
      const wav = encodeWavPcm16(rendered.getChannelData(0), sampleRate);
      const blob = new Blob([wav.buffer as ArrayBuffer], { type: "audio/wav" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = dubExportFilename(video.originalTitle, dubLang, !plan.complete);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      if (!plan.complete) setExportDubMsg(t.downloadDubPartial);
    } catch {
      setExportDubMsg(t.dubErrorMsg);
    } finally {
      setExportingDub(false);
    }
  }

  /** Enregistreur vocal PRO (MediaRecorder → Gemini Audio API) — ne s'arrête JAMAIS tout seul */
  async function toggleProVoiceRecorder() {
    if (recording) {
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "audio/mp4";

      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 400) return;

        setTranscribingVoice(true);
        try {
          const fd = new FormData();
          fd.append("audio", blob, "voice.webm");
          fd.append("lang", activeLang);
          const res = await fetch("/api/voice-transcribe", {
            method: "POST",
            body: fd,
          });
          if (res.ok) {
            const json = (await res.json()) as { text?: string };
            if (json.text) {
              setQuestion((prev) => (prev ? `${prev} ${json.text}` : json.text!));
            }
          }
        } catch {
          // ignore
        } finally {
          setTranscribingVoice(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordSeconds(0);
      setRecording(true);
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setRecording(false);
    }
  }

  async function sendGeminiQuestion(customPrompt?: string) {
    const q = (customPrompt ?? question).trim();
    if (!q || asking) return;
    setActiveTab("gemini");
    setAsking(true);
    if (!customPrompt) setQuestion("");

    const history = qaList.flatMap((entry) => [
      { role: "user" as const, content: entry.q },
      { role: "assistant" as const, content: entry.a },
    ]);

    try {
      const res = await fetch("/api/video-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          videoId: video.videoId,
          title: video.translatedTitle,
          originalTitle: video.originalTitle,
          aiSummary: video.aiSummary,
          targetLang: activeLang,
          topComments: video.topCommentsSample,
          history,
        }),
      });
      const json = (await res.json()) as {
        answer?: string;
        provider?: string;
        watchedVideo?: boolean;
      };
      setQaList((prev) => [
        ...prev,
        {
          q,
          a: json.answer || "Réponse indisponible pour le moment.",
          provider: json.provider,
          watchedVideo: json.watchedVideo,
        },
      ]);
    } catch {
      setQaList((prev) => [
        ...prev,
        { q, a: "Impossible de joindre Gemini pour le moment. Réessaie." },
      ]);
    } finally {
      setAsking(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-slate-950/75 backdrop-blur-md sm:items-center sm:p-6"
      onClick={handleClose}
    >
      <div
        dir={t.dir ?? "ltr"}
        className="safe-top safe-bottom relative flex h-[100dvh] w-full max-w-6xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[92dvh] sm:rounded-3xl sm:border sm:border-slate-200/80 dark:bg-[#0B1120] sm:dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Barre haute */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3.5 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-2.5 py-0.5 font-mono text-[10px] font-bold text-white">
                {t.scoreAiLabel} {video.scores.total}/100
              </span>
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {t.originLabel} : {video.originalLang}
              </span>
              {true && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                  <VolumeX className="h-3 w-3" /> {t.dubBadgeLabel} {dubLang.toUpperCase()}
                  {speakerProfile
                    ? speakerProfile.speakers && speakerProfile.speakers.length > 1
                      ? ` · ${speakerProfile.speakers.length} ${t.voicesUnit}`
                      : ` · ${speakerProfile.primaryGender === "female" ? t.voiceFemaleLabel : t.voiceMaleLabel}`
                    : ""}
                </span>
              )}
              <span className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                {video.channelTitle}
                {video.channelCreatedAt && (
                  <span className="ml-1.5 inline-flex items-center gap-1">
                    · <Calendar className="h-3 w-3" /> {new Date(video.channelCreatedAt).getFullYear()}
                  </span>
                )}
              </span>
            </div>
            <h2 className="mt-1 truncate font-display text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
              {video.translatedTitle}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#0EA5E9]/40 bg-[#0EA5E9]/10 px-2.5 py-2 text-base font-bold sm:min-h-0 sm:py-1.5 sm:text-xs text-[#0284C7] dark:text-[#38BDF8]">
              <Languages className="h-3.5 w-3.5" />
              <select
                value={dubLang}
                onChange={(e) => handleSwitchDubLang(e.target.value)}
                aria-label={t.dubLangLabel}
                className="cursor-pointer bg-transparent font-bold text-slate-900 focus:outline-none dark:text-white"
              >
                {PLAYER_LANGS.map((l) => (
                  <option key={l.code} value={l.code} className="text-slate-900">
                    {l.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={onToggleSave}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                isSaved
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "border-slate-200 bg-white text-slate-700 hover:border-[#2563EB]/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              }`}
            >
              {isSaved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isSaved ? t.savedBtn : t.saveBtn}</span>
            </button>
            <a
              href={video.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:border-[#2563EB]/40 hover:text-[#2563EB] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              YouTube
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={handleClose}
              aria-label={t.closePlayerLabel}
              className="rounded-xl border border-slate-200 p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Corps split-view */}
        <div className="grid flex-1 overflow-y-auto lg:grid-cols-12">
          {/* Lecteur YT.Player + Écran Studio de préparation du doublage */}
          <div className="flex flex-col border-b border-slate-200/80 p-4 sm:p-5 lg:col-span-7 lg:border-b-0 lg:border-r dark:border-slate-800">
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-lg">
              <div ref={playerHostRef} className="h-full w-full" />

              {/* Overlay Studio de préparation du doublage (vidéo en pause + barre de progression live) */}
              {dubLoading && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-slate-950/85 p-6 text-center backdrop-blur-md">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white shadow-lg">
                    <Headphones className="h-6 w-6 animate-pulse" />
                  </div>
                  <p className="mt-3 font-display text-sm font-extrabold text-white">
                    {t.dubPreparingTitle} ({dubLang.toUpperCase()})
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-300">
                    {dubStatusText}
                  </p>
                  <div className="mt-4 h-2 w-full max-w-64 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] transition-all duration-500"
                      style={{ width: `${dubProgress}%` }}
                    />
                  </div>
                  <p className="mt-1.5 font-mono text-[11px] font-bold text-[#38BDF8]">
                    {dubProgress} %
                  </p>
                  <button
                    type="button"
                    onClick={() => stopDubbing(true)}
                    className="mt-3 rounded-lg border border-slate-700 px-3 py-1 text-[11px] font-semibold text-slate-300 hover:bg-slate-800"
                  >
                    {t.dubCancelBtn}
                  </button>
                </div>
              )}
            </div>

            {/* Sous-titre doublé synchronisé en direct */}
            {dubActive && (
              <div className="mt-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 px-4 py-2.5">
                <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  <Headphones className="h-3.5 w-3.5" />
                  {t.dubActiveBanner} ({dubLang.toUpperCase()}) · {t.originalVolumeLabel} {origVolume} % · {t.dubProgressLabel} {dubProgress} %
                  {dubPreparingMore && (
                    <span className="ml-2 normal-case tracking-normal text-slate-500 dark:text-slate-400">
                      · {dubStatusText}
                    </span>
                  )}
                </p>
                <p className="mt-1 text-xs font-medium leading-relaxed text-slate-800 dark:text-slate-100">
                  {/^\s*(…|\.\.\.)\s*$/.test(currentCaption)
                    ? dubStatusText || t.dubPreparingTitle
                    : currentCaption || dubStatusText || t.dubPreparingTitle}
                </p>
              </div>
            )}

            {/* 3 scores Viraltor */}
            <div className="mt-4 grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-3">
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500">
                  <Flame className="h-3 w-3 text-[#2563EB]" /> {t.velocityLabel}
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white">
                  {video.viewsPerDay.toLocaleString("fr-FR")} / j
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500">
                  <ThumbsUp className="h-3 w-3 text-emerald-500" /> {t.approvalLabel}
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  {video.likeRatioPct} %
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500">
                  <MessageSquare className="h-3 w-3 text-[#0EA5E9]" /> {t.sentimentLabel}
                </p>
                <p className="mt-1 font-mono text-sm font-bold capitalize text-slate-900 dark:text-white">
                  {video.sentiment === "positive"
                    ? t.sentimentPositive
                    : video.sentiment === "negative"
                      ? t.sentimentNegative
                      : t.sentimentMixed}
                </p>
              </div>
            </div>
          </div>

          {/* Panneau IA : Onglets « Fiche IA & Audio » (défaut) + « Demander à Gemini » */}
          <div className="flex flex-col p-4 sm:p-5 lg:col-span-5">
            {enableAiChat && (
              <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200/80 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setActiveTab("study")}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-3 text-xs font-bold transition-all sm:min-h-0 sm:py-2 ${
                    activeTab === "study"
                      ? "bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  {t.tabStudy}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("gemini")}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-3 text-xs font-bold transition-all sm:min-h-0 sm:py-2 ${
                    activeTab === "gemini"
                      ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {t.tabGemini}
                </button>
              </div>
            )}

            {/* === ONGLET GEMINI (Horodatages cliquables [MM:SS] + Micro Pro Gemini) === */}
            {enableAiChat && activeTab === "gemini" ? (
              <div className="flex flex-1 flex-col">
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#2563EB]/20 bg-gradient-to-r from-[#2563EB]/10 via-[#0EA5E9]/8 to-transparent px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#2563EB] dark:text-[#38BDF8]" />
                    <div>
                      <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">
                        {t.geminiTitle}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        {t.geminiSub} ({activeLang.toUpperCase()}) · {t.clickableTimestamps}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                    <Eye className="h-2.5 w-2.5" /> {t.liveAnalysisBadge}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {t.quickChips.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      disabled={asking}
                      onClick={() => sendGeminiQuestion(chip.prompt)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:border-[#2563EB]/50 hover:bg-[#2563EB]/8 hover:text-[#2563EB] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-[#38BDF8]/50 dark:hover:text-[#38BDF8]"
                    >
                      ✨ {chip.label}
                    </button>
                  ))}
                </div>

                <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1" style={{ minHeight: "190px", maxHeight: "310px" }}>
                  {qaList.length === 0 && !asking ? (
                    <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 p-5 text-center dark:border-slate-800">
                      <Sparkles className="h-6 w-6 text-[#0EA5E9]" />
                      <p className="mt-2 font-display text-xs font-bold text-slate-800 dark:text-slate-200">
                        {t.geminiEmptyTitle}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {t.geminiEmptySub} ({activeLang.toUpperCase()})
                      </p>
                    </div>
                  ) : (
                    <>
                      {qaList.map((item, idx) => (
                        <div key={idx} className="space-y-1.5 text-xs">
                          <div className="flex justify-end">
                            <p className="max-w-[88%] rounded-2xl rounded-br-sm bg-[#2563EB] px-3 py-2 font-medium text-white">
                              {item.q}
                            </p>
                          </div>
                          <div className="rounded-2xl rounded-bl-sm border border-slate-200/80 bg-slate-50 p-3 text-slate-700 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-200">
                            <FormattedGeminiAnswer text={item.a} onSeek={seekToSecond} />
                            {item.provider === "gemini" && (
                              <p className="mt-1.5 flex items-center gap-1 font-mono text-[9px] font-semibold text-[#0EA5E9]">
                                <Sparkles className="h-2.5 w-2.5" />
                                Gemini {item.watchedVideo ? `· ${t.syncedTimestamps}` : "· IA"}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                      {asking && (
                        <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-50 px-3 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB]" />
                          {t.geminiThinking}
                        </div>
                      )}
                      <div ref={chatEndRef} />
                    </>
                  )}
                </div>

                {/* Barre de chat avec Micro Pro Gemini (MediaRecorder → /api/voice-transcribe) */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendGeminiQuestion();
                  }}
                  className="mt-3 flex items-center gap-2 border-t border-slate-200/70 pt-3 dark:border-slate-800"
                >
                  <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder={
                      recording
                        ? `Enregistrement vocal en cours (0:${String(recordSeconds).padStart(2, "0")})… clique sur Stop`
                        : transcribingVoice
                          ? "Transcription IA Gemini en cours…"
                          : t.geminiPlaceholder
                    }
                    className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-base text-slate-900 sm:min-h-0 sm:text-xs placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={toggleProVoiceRecorder}
                    disabled={asking || transcribingVoice}
                    title={recording ? "Arrêter et transcrire" : "Dicter ta question (Gemini Audio Pro)"}
                    aria-label={recording ? "Arrêter l'enregistrement" : "Enregistrer un message vocal"}
                    className={`inline-flex h-11 min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-xl border px-2.5 sm:h-9 sm:min-w-0 text-xs font-bold transition-all ${
                      recording
                        ? "animate-pulse border-red-500 bg-red-500 text-white shadow-md"
                        : "border-slate-200 bg-white text-slate-600 hover:border-[#2563EB]/50 hover:text-[#2563EB] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    }`}
                  >
                    {transcribingVoice ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
                    ) : recording ? (
                      <>
                        <Square className="h-3 w-3 fill-current" />
                        <span className="font-mono text-[10px]">
                          0:{String(recordSeconds).padStart(2, "0")}
                        </span>
                      </>
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="submit"
                    disabled={asking || !question.trim()}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r sm:h-9 sm:w-9 from-[#2563EB] to-[#0EA5E9] text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-40"
                    aria-label={t.sendQuestionLabel}
                  >
                    {asking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </button>
                </form>
              </div>
            ) : (
              /* === ONGLET PAR DÉFAUT : DOUBLAGE IA PRO + FICHE IA === */
              <div className="flex flex-col space-y-4">
                <div className="rounded-2xl border border-[#2563EB]/25 bg-gradient-to-br from-[#2563EB]/10 via-[#0EA5E9]/5 to-transparent p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-display text-xs font-extrabold uppercase tracking-wider text-[#2563EB] dark:text-[#38BDF8]">
                      <Headphones className="h-4 w-4" />
                      {t.audioTitle} ({dubLang.toUpperCase()})
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      <Crown className="h-2.5 w-2.5" /> PRO
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                    {t.dubPromoCopy}
                  </p>

                  {/* Curseurs TOUJOURS visibles avant lancement, au-dessus du bouton (retest 29/12 : absents à l'écran, sous le pli) : niveau exact conservé, jamais remis à 12. */}
                  {true && (
                    <div className="mt-3 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        🔊 {t.originalVolumeLabel} · {origVolume} %
                        <input
                          type="range"
                          min={0}
                          max={60}
                          step={1}
                          value={origVolume}
                          onChange={(e) => {
                            origVolumeTouchedRef.current = true;
                            origVolumeRef.current = Number(e.target.value);
                            setOrigVolume(Number(e.target.value));
                            applyDucking();
                          }}
                          aria-label={t.originalVolumeLabel}
                          className="mt-1 w-full accent-[#2563EB]"
                        />
                      </label>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        🎧 {t.dubVolumeLabel} · {dubVolume} %
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={dubVolume}
                          onChange={(e) => setDubVolume(Number(e.target.value))}
                          aria-label={t.dubVolumeLabel}
                          className="mt-1 w-full accent-emerald-500"
                        />
                      </label>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={toggleSynchronizedDubbing}
                    disabled={dubLoading}
                    style={{
                      backgroundColor: dubActive ? "#DC2626" : "#1D4ED8",
                      color: "#FFFFFF",
                      opacity: 1,
                    }}
                    className={`mt-3 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 px-4 py-3.5 text-sm font-extrabold text-white shadow-lg transition-colors sm:min-h-[48px] sm:py-3 ${
                      dubActive
                        ? "border-rose-300 bg-rose-600 opacity-100 hover:bg-rose-500 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-300"
                        : "border-blue-300 bg-[#1D4ED8] opacity-100 hover:bg-[#2563EB] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 disabled:cursor-wait disabled:bg-[#1E40AF] disabled:opacity-100"
                    }`}
                  >
                    {dubLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t.dubPreparingTitle} ({dubProgress} %)…
                      </>
                    ) : dubActive ? (
                      <>
                        <VolumeX className="h-4 w-4" />
                        {t.dubDeactivateBtn}
                      </>
                    ) : (
                      <>
                        <Headphones className="h-4 w-4" />
                        {t.dubActivateBtn} {dubLang.toUpperCase()}
                      </>
                    )}
                  </button>



                  {(dubActive || dubSegments.length > 0) && (
                    <button
                      type="button"
                      onClick={exportDubbedAudio}
                      disabled={exportingDub || dubSegments.length === 0}
                      className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-bold text-amber-700 transition-colors hover:bg-amber-500/20 disabled:opacity-60 dark:text-amber-300"
                    >
                      {exportingDub ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {t.downloadDubPreparing}
                        </>
                      ) : (
                        <>
                          <Download className="h-4 w-4" />
                          {t.downloadDubBtn} ({dubLang.toUpperCase()})
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold">
                            <Crown className="h-2.5 w-2.5" /> PRO
                          </span>
                        </>
                      )}
                    </button>
                  )}
                  {exportDubMsg && (
                    <p className="mt-2 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                      {exportDubMsg}
                    </p>
                  )}

                  {dubError && (
                    <div className="mt-2 flex items-center gap-2">
                      <p className="text-[11px] font-medium text-red-500">{dubError}</p>
                      {!dubLoading && (
                        <button
                          type="button"
                          onClick={() =>
                            void startDubbing(
                              dubLang,
                              0,
                              dubStartPosRef.current ?? undefined
                            )
                          }
                          className="shrink-0 rounded-lg border border-red-300 px-2 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950"
                        >
                          {getDict(dubErrorLang ?? dubLang).dubRetryBtn}
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={toggleAudioSummary}
                    disabled={loadingStudy}
                    className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-[11px] font-bold text-slate-700 transition-colors hover:border-[#2563EB]/40 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200"
                  >
                    {speaking ? (
                      <>
                        <Square className="h-3 w-3 fill-current" />
                        {t.stopAudioBtn}
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5 text-[#2563EB]" />
                        {t.listenAudioBtn} ({activeLang.toUpperCase()})
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-4">
                  {loadingStudy ? (
                    <div className="flex items-center gap-2.5 py-6 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
                      {t.generatingStudy}
                    </div>
                  ) : study ? (
                    <>
                      <div>
                        <div className="flex items-center justify-between">
                          <h3 className="flex items-center gap-1.5 font-display text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                            <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
                            {t.keyTakeawaysTitle}
                          </h3>
                          {study.watchedVideo && (
                            <span className="font-mono text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                              ✓ {t.liveAnalysisBadge}
                            </span>
                          )}
                        </div>
                        <ul className="mt-2 space-y-2">
                          {study.keyTakeaways.map((pt, i) => (
                            <li
                              key={i}
                              className="flex items-start gap-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                            >
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="border-t border-slate-200/80 pt-3.5 dark:border-slate-800">
                        <h3 className="font-display text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                          {t.actionPlanTitle}
                        </h3>
                        <ol className="mt-2 space-y-2">
                          {study.actionSteps.map((step, i) => (
                            <li
                              key={i}
                              className="flex items-start gap-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                            >
                              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#2563EB] font-mono text-[10px] font-bold text-white">
                                {i + 1}
                              </span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
