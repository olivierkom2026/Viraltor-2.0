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
} from "lucide-react";
import type { ViraltorVideoResult } from "@/lib/viraltor/types";
import { getDict } from "@/lib/viraltor/i18n";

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
};

type SpeakerProfile = {
  primaryGender: "male" | "female";
  ageGroup?: AgeGroup;
  multiSpeaker: boolean;
  tone: string;
  pace: "calm" | "normal" | "energetic";
};

type YTPlayerInstance = {
  mute: () => void;
  unMute: () => void;
  isMuted?: () => boolean;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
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
  query,
  isSaved,
  enableAiChat = true,
  onToggleSave,
  onLanguageChange,
  onClose,
}: {
  video: ViraltorVideoResult;
  targetLang: string;
  query: string;
  isSaved: boolean;
  enableAiChat?: boolean;
  onToggleSave: () => void;
  onLanguageChange?: (lang: string) => void;
  onClose: () => void;
}) {
  const [activeLang, setActiveLang] = useState(targetLang);
  const t = getDict(activeLang);
  const [activeTab, setActiveTab] = useState<"gemini" | "study">("study");
  const [study, setStudy] = useState<StudyGuide | null>(null);
  const [loadingStudy, setLoadingStudy] = useState(true);
  const [speaking, setSpeaking] = useState(false);

  // === STUDIO DE DOUBLAGE IA SYNCHRONISÉ (MUTE 100 % + VOIX HD HOMME/FEMME + PROGRESSION) ===
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const [dubActive, setDubActive] = useState(false);
  const [dubLoading, setDubLoading] = useState(false);
  const [dubProgress, setDubProgress] = useState(0);
  const [dubStatusText, setDubStatusText] = useState("");
  const [dubError, setDubError] = useState<string | null>(null);
  const [speakerProfile, setSpeakerProfile] = useState<SpeakerProfile | null>(null);
  const [dubSegments, setDubSegments] = useState<DubSegment[]>([]);
  const [currentCaption, setCurrentCaption] = useState<string>("");
  const currentSegIdxRef = useRef<number>(-1);
  const playedSegsRef = useRef<Set<number>>(new Set());
  const isSwitchingSegRef = useRef<boolean>(false);
  const lastTimeRef = useRef<number>(0);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<string, string>>(new Map());
  const inflightAudioRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const dubActiveRef = useRef(false);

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
    setActiveLang(targetLang);
  }, [targetLang]);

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
          cc_lang_pref: activeLang,
          hl: activeLang,
        },
        events: {
          onReady: (e: { target: YTPlayerInstance }) => {
            if (dubActiveRef.current) {
              e.target.mute();
            }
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
  }, [video.videoId, activeLang]);

  function seekToSecond(sec: number) {
    try {
      ytPlayerRef.current?.seekTo(sec, true);
      ytPlayerRef.current?.playVideo();
      if (dubActiveRef.current) {
        currentSegIdxRef.current = -1;
        playedSegsRef.current.clear();
        lastTimeRef.current = sec;
        if (audioElRef.current) {
          audioElRef.current.pause();
          audioElRef.current = null;
        }
      }
    } catch {
      // ignore
    }
  }

  function stopDubbing(unmuteOriginal = true) {
    setDubActive(false);
    setDubLoading(false);
    setDubProgress(0);
    setDubStatusText("");
    setCurrentCaption("");
    currentSegIdxRef.current = -1;
    playedSegsRef.current.clear();
    isSwitchingSegRef.current = false;
    lastTimeRef.current = 0;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (unmuteOriginal) {
      try {
        ytPlayerRef.current?.unMute();
      } catch {
        // ignore
      }
    }
  }

  useEffect(() => {
    const cacheMap = audioCacheRef.current;
    const inflightMap = inflightAudioRef.current;
    return () => {
      stopDubbing(false);
      cacheMap.forEach((url) => URL.revokeObjectURL(url));
      cacheMap.clear();
      inflightMap.clear();
    };
  }, [video.videoId, activeLang]);

  // Génère / met en cache la voix studio HD Gemini TTS (homme/femme + ton + rythme)
  function getSegmentAudioUrl(
    segIndex: number,
    segments: DubSegment[],
    profile: SpeakerProfile | null
  ): Promise<string | null> {
    const seg = segments[segIndex];
    if (!seg) return Promise.resolve(null);
    const key = `${video.videoId}:${activeLang}:${segIndex}`;
    const cached = audioCacheRef.current.get(key);
    if (cached) return Promise.resolve(cached);

    const existingPromise = inflightAudioRef.current.get(key);
    if (existingPromise) return existingPromise;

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
            pace: profile?.pace || "normal",
            targetLang: activeLang,
          }),
        });
        if (!res.ok) return null;
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        audioCacheRef.current.set(key, url);
        return url;
      } catch {
        return null;
      } finally {
        inflightAudioRef.current.delete(key);
      }
    })();

    inflightAudioRef.current.set(key, p);
    return p;
  }

  // Boucle de synchronisation stricte : ZERO répétition + ajustement auto playbackRate + préchargement 3 segments
  useEffect(() => {
    if (!dubActive || dubSegments.length === 0) return;

    try {
      ytPlayerRef.current?.mute();
    } catch {
      // ignore
    }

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

      // Coupe le son original UNIQUEMENT s'il n'est pas déjà muet (évite tout clignotement de l'icône YouTube !)
      try {
        if (typeof player.isMuted === "function" && !player.isMuted()) {
          player.mute();
        }
      } catch {
        // ignore
      }

      // Si l'utilisateur recule manuellement dans la vidéo (> 3 s), on ré-autorise les segments à partir de curTime
      if (curTime < lastTimeRef.current - 3) {
        for (let i = 0; i < dubSegments.length; i++) {
          if (dubSegments[i].endSec > curTime) {
            playedSegsRef.current.delete(i);
          }
        }
        currentSegIdxRef.current = -1;
        if (audioElRef.current) {
          audioElRef.current.pause();
          audioElRef.current = null;
        }
      }
      lastTimeRef.current = curTime;

      if (state === 2) {
        if (audioElRef.current && !audioElRef.current.paused) {
          audioElRef.current.pause();
        }
        return;
      }
      if (state === 1 && audioElRef.current && audioElRef.current.paused && currentSegIdxRef.current >= 0) {
        audioElRef.current.play().catch(() => {});
      }
      if (state !== 1 || isSwitchingSegRef.current) return;

      const idx = dubSegments.findIndex(
        (s, i) =>
          curTime >= s.startSec &&
          (curTime < s.endSec || (i === dubSegments.length - 1 && curTime < s.endSec + 10))
      );

      // Ne JAMAIS rejouer un segment déjà joué ou en cours !
      if (idx === -1 || idx === currentSegIdxRef.current || playedSegsRef.current.has(idx)) {
        return;
      }

      isSwitchingSegRef.current = true;
      currentSegIdxRef.current = idx;
      playedSegsRef.current.add(idx);
      const seg = dubSegments[idx];
      setCurrentCaption(seg.text);

      // Précharge les 3 segments suivants en arrière-plan
      for (let ahead = 1; ahead <= 3; ahead++) {
        if (idx + ahead < dubSegments.length) {
          void getSegmentAudioUrl(idx + ahead, dubSegments, speakerProfile);
        }
      }

      try {
        if (audioElRef.current) {
          audioElRef.current.pause();
          audioElRef.current = null;
        }

        const audioUrl = await getSegmentAudioUrl(idx, dubSegments, speakerProfile);
        if (!dubActiveRef.current || currentSegIdxRef.current !== idx) return;

        if (audioUrl) {
          const audio = new Audio(audioUrl);
          const windowSec = Math.max(4, seg.endSec - seg.startSec);
          audio.onloadedmetadata = () => {
            if (audio.duration && Number.isFinite(audio.duration)) {
              // Ajuste subtilement la vitesse (0.94x à 1.22x) pour finir exactement au rythme de la vidéo
              const ratio = audio.duration / windowSec;
              if (ratio > 1.03 || ratio < 0.9) {
                audio.playbackRate = Math.min(1.22, Math.max(0.94, ratio));
              }
            }
          };
          audioElRef.current = audio;
          audio.play().catch(() => {});
        }
      } finally {
        isSwitchingSegRef.current = false;
      }
    }, 250);

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dubActive, dubSegments, speakerProfile, activeLang, video.videoId]);

  /** Lance le Studio de préparation du doublage COMPLET (toute la durée de la vidéo, lot par lot, 1 % → 100 %) */
  async function toggleSynchronizedDubbing() {
    if (dubActive) {
      stopDubbing(true);
      return;
    }

    setDubLoading(true);
    setDubError(null);
    setDubProgress(2);
    setDubStatusText("Extraction du script complet de la vidéo & analyse de la voix (sexe, âge, ton)…");

    try {
      ytPlayerRef.current?.pauseVideo();
    } catch {
      // ignore
    }

    try {
      const res = await fetch("/api/dubbing/script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId: video.videoId,
          title: video.originalTitle,
          durationLabel: video.durationLabel,
          targetLang: activeLang,
        }),
      });
      const json = (await res.json()) as {
        mode?: "full_captions_batches" | "direct_segments";
        totalBlocks?: number;
        batches?: { startSec: number; endSec: number; text: string }[][];
        segments?: DubSegment[];
        speakerProfile?: SpeakerProfile;
        error?: string;
      };
      if (!res.ok) {
        throw new Error("Impossible d'analyser cette vidéo pour le doublage.");
      }

      const profile: SpeakerProfile = json.speakerProfile ?? {
        primaryGender: "male",
        ageGroup: "adult",
        multiSpeaker: false,
        tone: "warm and natural",
        pace: "normal",
      };
      setSpeakerProfile(profile);

      const genderLabel = profile.primaryGender === "female" ? "Voix Femme" : "Voix Homme";
      const ageLabel =
        profile.ageGroup === "child"
          ? "Enfant"
          : profile.ageGroup === "senior"
            ? "Senior"
            : profile.ageGroup === "young_adult"
              ? "Jeune"
              : "Adulte";

      let allSegments: DubSegment[] = [];

      if (json.mode === "full_captions_batches" && Array.isArray(json.batches) && json.batches.length > 0) {
        const totalBatches = json.batches.length;
        setDubProgress(12);
        setDubStatusText(
          `${genderLabel} (${ageLabel}) détectée · Traduction complète (${totalBatches} chapitres)…`
        );

        // Traduit TOUS les lots de la vidéo (du début 00:00 jusqu'à la fin !)
        for (let bIdx = 0; bIdx < totalBatches; bIdx++) {
          const bRes = await fetch("/api/dubbing/translate-batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              batch: json.batches[bIdx],
              targetLang: activeLang,
              primaryGender: profile.primaryGender,
              ageGroup: profile.ageGroup,
            }),
          });
          if (bRes.ok) {
            const bJson = (await bRes.json()) as { segments?: DubSegment[] };
            if (Array.isArray(bJson.segments)) {
              allSegments = [...allSegments, ...bJson.segments];
            }
          }
          const pct = 12 + Math.round(((bIdx + 1) / totalBatches) * 43);
          setDubProgress(pct);
          setDubStatusText(
            `${genderLabel} (${ageLabel}) · Script traduit : chapitre ${bIdx + 1}/${totalBatches}…`
          );
        }
      } else if (Array.isArray(json.segments) && json.segments.length > 0) {
        allSegments = json.segments;
        setDubProgress(55);
      }

      if (allSegments.length === 0) {
        throw new Error("Aucun script exploitable trouvé pour cette vidéo.");
      }

      setDubSegments(allSegments);
      currentSegIdxRef.current = -1;
      playedSegsRef.current.clear();
      lastTimeRef.current = 0;

      // Pré-génération des pistes audio HD Gemini TTS (jusqu'à 8 blocs initiaux = ~2 minutes d'avance garantie !)
      const preloadCount = Math.min(8, allSegments.length);
      let readyCount = 0;
      for (let i = 0; i < preloadCount; i += 2) {
        const pair = [i, i + 1].filter((idx) => idx < preloadCount);
        await Promise.all(
          pair.map((idx) =>
            getSegmentAudioUrl(idx, allSegments, profile).then((url) => {
              readyCount += 1;
              setDubProgress(55 + Math.round((readyCount / preloadCount) * 44));
              setDubStatusText(
                `${genderLabel} (${ageLabel}) · Synthèse vocale HD (${readyCount}/${preloadCount} pistes prêtes)…`
              );
              return url;
            })
          )
        );
      }

      setDubProgress(100);
      setDubStatusText(`Doublage complet prêt (${allSegments.length} séquences) ! Lancement…`);

      try {
        ytPlayerRef.current?.mute();
        ytPlayerRef.current?.seekTo(0, true);
        ytPlayerRef.current?.playVideo();
      } catch {
        // ignore
      }
      setDubActive(true);
    } catch (e) {
      setDubError(
        e instanceof Error ? e.message : "Erreur temporaire du doublage IA."
      );
      try {
        ytPlayerRef.current?.unMute();
      } catch {
        // ignore
      }
    } finally {
      setDubLoading(false);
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
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function handleSwitchLang(next: string) {
    stopDubbing(true);
    setDubSegments([]);
    setSpeakerProfile(null);
    setActiveLang(next);
    onLanguageChange?.(next);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-md sm:p-6"
      onClick={onClose}
    >
      <div
        dir={t.dir ?? "ltr"}
        className="relative flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0B1120]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Barre haute */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-2.5 py-0.5 font-mono text-[10px] font-bold text-white">
                {t.scoreAiLabel} {video.scores.total}/100
              </span>
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {t.originLabel} : {video.originalLang}
              </span>
              {dubActive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                  <VolumeX className="h-3 w-3" /> Doublage {activeLang.toUpperCase()}
                  {speakerProfile
                    ? ` · ${speakerProfile.primaryGender === "female" ? "Voix Femme" : "Voix Homme"}`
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
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#0EA5E9]/40 bg-[#0EA5E9]/10 px-2.5 py-1.5 text-xs font-bold text-[#0284C7] dark:text-[#38BDF8]">
              <Languages className="h-3.5 w-3.5" />
              <select
                value={activeLang}
                onChange={(e) => handleSwitchLang(e.target.value)}
                aria-label="Langue de doublage"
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
              onClick={onClose}
              aria-label="Fermer le lecteur"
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
                    Préparation du Doublage IA ({activeLang.toUpperCase()})
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-300">
                    {dubStatusText || "Analyse de la voix et génération des pistes audio HD…"}
                  </p>
                  <div className="mt-4 h-2 w-64 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] transition-all duration-500"
                      style={{ width: `${dubProgress}%` }}
                    />
                  </div>
                  <p className="mt-1.5 font-mono text-[11px] font-bold text-[#38BDF8]">
                    {dubProgress} %
                  </p>
                </div>
              )}
            </div>

            {/* Sous-titre doublé synchronisé en direct */}
            {dubActive && (
              <div className="mt-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 px-4 py-2.5">
                <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  <Headphones className="h-3.5 w-3.5" />
                  Doublage IA ({activeLang.toUpperCase()}) · Audio d&apos;origine coupé 100 %
                </p>
                <p className="mt-1 text-xs font-medium leading-relaxed text-slate-800 dark:text-slate-100">
                  {currentCaption || "Synchronisation vocale en cours sur la lecture vidéo…"}
                </p>
              </div>
            )}

            {/* 3 scores Viraltor */}
            <div className="mt-4 grid grid-cols-3 gap-2.5">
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
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all ${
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
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all ${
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
                        {t.geminiSub} ({activeLang.toUpperCase()}) · Horodatages cliquables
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
                                Gemini {item.watchedVideo ? "· Horodatages synchronisés" : "· IA"}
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
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={toggleProVoiceRecorder}
                    disabled={asking || transcribingVoice}
                    title={recording ? "Arrêter et transcrire" : "Dicter ta question (Gemini Audio Pro)"}
                    aria-label={recording ? "Arrêter l'enregistrement" : "Enregistrer un message vocal"}
                    className={`inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition-all ${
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
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-40"
                    aria-label="Envoyer à Gemini"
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
                      {t.audioTitle} ({activeLang.toUpperCase()})
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      <Crown className="h-2.5 w-2.5" /> PRO
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                    Détecte automatiquement la voix (homme/femme), le ton et le rythme, coupe 100 % de l&apos;audio d&apos;origine et double en {activeLang.toUpperCase()}.
                  </p>

                  <button
                    type="button"
                    onClick={toggleSynchronizedDubbing}
                    disabled={dubLoading}
                    className={`mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-md transition-all disabled:opacity-60 ${
                      dubActive
                        ? "bg-gradient-to-r from-emerald-600 to-teal-500 hover:opacity-95"
                        : "bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] hover:opacity-95"
                    }`}
                  >
                    {dubLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Préparation studio ({dubProgress} %)…
                      </>
                    ) : dubActive ? (
                      <>
                        <VolumeX className="h-4 w-4" />
                        Désactiver le doublage (Son original)
                      </>
                    ) : (
                      <>
                        <Headphones className="h-4 w-4" />
                        Activer le Doublage IA en {activeLang.toUpperCase()}
                      </>
                    )}
                  </button>

                  {dubError && (
                    <p className="mt-2 text-[11px] font-medium text-red-500">{dubError}</p>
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
                              ✓ Analyse vidéo live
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
