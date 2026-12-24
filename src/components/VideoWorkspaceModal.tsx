"use client";

import { useEffect, useRef, useState } from "react";
import {
  X,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  Volume2,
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
} from "lucide-react";
import type { ViraltorVideoResult } from "@/lib/viraltor/types";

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

const QUICK_PROMPTS = [
  {
    label: "Résumer la vidéo",
    prompt: "Résume cette vidéo de façon claire et structurée : quel est le message principal ?",
  },
  {
    label: "Outils & secrets cités",
    prompt: "Quels sont les outils, méthodes, chiffres ou astuces clés mentionnés dans cette vidéo ?",
  },
  {
    label: "Étapes concrètes",
    prompt: "Donne-moi un plan d'action étape par étape pour appliquer ce que montre cette vidéo dès aujourd'hui.",
  },
  {
    label: "Avis des commentaires",
    prompt: "Que disent les commentaires de cette vidéo ? Y a-t-il des limites ou des précautions à connaître ?",
  },
];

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
  const [activeTab, setActiveTab] = useState<"gemini" | "study">(
    enableAiChat ? "gemini" : "study"
  );
  const [study, setStudy] = useState<StudyGuide | null>(null);
  const [loadingStudy, setLoadingStudy] = useState(true);
  const [speaking, setSpeaking] = useState(false);

  // Assistant « Demander à Gemini » intégré au lecteur
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [qaList, setQaList] = useState<ChatEntry[]>([]);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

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

  const embedUrl = `https://www.youtube.com/embed/${video.videoId}?autoplay=1&rel=0&cc_load_policy=1&cc_lang_pref=${encodeURIComponent(
    activeLang
  )}&hl=${encodeURIComponent(activeLang)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-md sm:p-6"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0B1120]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Barre haute : Titre + SÉLECTEUR DE LANGUE VISIBLE IMMÉDIATEMENT + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-2.5 py-0.5 font-mono text-[10px] font-bold text-white">
                Score IA {video.scores.total}/100
              </span>
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                Origine : {video.originalLang}
              </span>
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

          {/* Contrôles directs en en-tête : Langue en direct + Sauvegarder + YouTube + Fermer */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#0EA5E9]/40 bg-[#0EA5E9]/10 px-2.5 py-1.5 text-xs font-bold text-[#0284C7] dark:text-[#38BDF8]">
              <Languages className="h-3.5 w-3.5" />
              <select
                value={activeLang}
                onChange={(e) => handleSwitchLang(e.target.value)}
                aria-label="Langue de traduction"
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
              <span className="hidden sm:inline">{isSaved ? "Sauvegardée" : "Sauvegarder"}</span>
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
          {/* Lecteur vidéo intégré */}
          <div className="flex flex-col border-b border-slate-200/80 p-4 sm:p-5 lg:col-span-7 lg:border-b-0 lg:border-r dark:border-slate-800">
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-lg">
              <iframe
                key={`${video.videoId}-${activeLang}`}
                src={embedUrl}
                title={video.translatedTitle}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>

            {/* 3 scores Viraltor */}
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500">
                  <Flame className="h-3 w-3 text-[#2563EB]" /> Vélocité
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white">
                  {video.viewsPerDay.toLocaleString("fr-FR")} / j
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500">
                  <ThumbsUp className="h-3 w-3 text-emerald-500" /> Likes
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  {video.likeRatioPct} %
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500">
                  <MessageSquare className="h-3 w-3 text-[#0EA5E9]" /> Avis IA
                </p>
                <p className="mt-1 font-mono text-sm font-bold capitalize text-slate-900 dark:text-white">
                  {video.sentiment === "positive"
                    ? "Positif"
                    : video.sentiment === "negative"
                      ? "Négatif"
                      : "Mitigé"}
                </p>
              </div>
            </div>
          </div>

          {/* Panneau IA : Onglets « Demander à Gemini » + « Fiche IA & Audio » */}
          <div className="flex flex-col p-4 sm:p-5 lg:col-span-5">
            {enableAiChat && (
              <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200/80 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setActiveTab("gemini")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all ${
                    activeTab === "gemini"
                      ? "bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Demander à Gemini
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("study")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all ${
                    activeTab === "study"
                      ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Fiche IA &amp; Audio
                </button>
              </div>
            )}

            {/* === ONGLET 1 : DEMANDER À GEMINI (façon YouTube Ask) === */}
            {enableAiChat && activeTab === "gemini" ? (
              <div className="flex flex-1 flex-col">
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#2563EB]/20 bg-gradient-to-r from-[#2563EB]/10 via-[#0EA5E9]/8 to-transparent px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#2563EB] dark:text-[#38BDF8]" />
                    <div>
                      <p className="font-display text-xs font-extrabold text-slate-900 dark:text-white">
                        Gemini · Assistant Vidéo
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        Pose n&apos;importe quelle question en {activeLang.toUpperCase()} sur cette vidéo
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                    <Eye className="h-2.5 w-2.5" /> Analyse live
                  </span>
                </div>

                {/* Quick Prompt Chips (façon YouTube Ask) */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((chip) => (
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

                {/* Fil de discussion Gemini */}
                <div className="mt-3 flex-1 space-y-3 overflow-y-auto pr-1" style={{ minHeight: "190px", maxHeight: "310px" }}>
                  {qaList.length === 0 && !asking ? (
                    <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 p-5 text-center dark:border-slate-800">
                      <Sparkles className="h-6 w-6 text-[#0EA5E9]" />
                      <p className="mt-2 font-display text-xs font-bold text-slate-800 dark:text-slate-200">
                        Clique sur une suggestion ou pose ta question
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Gemini analyse directement le contenu de la vidéo et te répond dans ta langue ({activeLang.toUpperCase()}).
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
                          <div className="rounded-2xl rounded-bl-sm border border-slate-200/80 bg-slate-50 p-3 leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-200">
                            <p className="whitespace-pre-line">{item.a}</p>
                            {item.provider === "gemini" && (
                              <p className="mt-1.5 flex items-center gap-1 font-mono text-[9px] font-semibold text-[#0EA5E9]">
                                <Sparkles className="h-2.5 w-2.5" />
                                Gemini {item.watchedVideo ? "· Vidéo analysée en direct" : "· Contexte IA"}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                      {asking && (
                        <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-50 px-3 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563EB]" />
                          Gemini analyse la vidéo et rédige sa réponse…
                        </div>
                      )}
                      <div ref={chatEndRef} />
                    </>
                  )}
                </div>

                {/* Champ de question */}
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
                    placeholder="Demander à Gemini à propos de cette vidéo…"
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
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
              /* === ONGLET 2 : FICHE IA & AUDIO TRADUIT === */
              <div className="flex flex-col space-y-4">
                <div className="rounded-2xl border border-[#2563EB]/25 bg-gradient-to-br from-[#2563EB]/10 via-[#0EA5E9]/5 to-transparent p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-display text-xs font-extrabold uppercase tracking-wider text-[#2563EB] dark:text-[#38BDF8]">
                      <Volume2 className="h-4 w-4" />
                      Audio &amp; Doublage IA ({activeLang.toUpperCase()})
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      <Crown className="h-2.5 w-2.5" /> PRO bientôt
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                    Synthèse vocale traduite en direct ({activeLang.toUpperCase()}) + sous-titres automatiques dans le lecteur.
                  </p>
                  <button
                    type="button"
                    onClick={toggleAudioSummary}
                    disabled={loadingStudy}
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-4 py-2.5 text-xs font-bold text-white shadow-md transition-all hover:opacity-95 disabled:opacity-50"
                  >
                    {speaking ? (
                      <>
                        <Square className="h-3.5 w-3.5 fill-current" />
                        Arrêter la lecture audio
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-4 w-4" />
                        Écouter le résumé traduit en {activeLang.toUpperCase()}
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-4">
                  {loadingStudy ? (
                    <div className="flex items-center gap-2.5 py-6 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
                      Gemini génère ta fiche IA en {activeLang.toUpperCase()}…
                    </div>
                  ) : study ? (
                    <>
                      <div>
                        <div className="flex items-center justify-between">
                          <h3 className="flex items-center gap-1.5 font-display text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                            <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
                            Points clés à retenir
                          </h3>
                          {study.watchedVideo && (
                            <span className="font-mono text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                              ✓ Gemini Vidéo Live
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
                          Plan d&apos;action rapide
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
