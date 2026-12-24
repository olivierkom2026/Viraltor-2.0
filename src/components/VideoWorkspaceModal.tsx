"use client";

import { useEffect, useState } from "react";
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
} from "lucide-react";
import type { ViraltorVideoResult } from "@/lib/viraltor/types";

type StudyGuide = {
  keyTakeaways: string[];
  actionSteps: string[];
  voiceScript: string;
};

const SPEECH_LOCALE: Record<string, string> = {
  fr: "fr-FR",
  en: "en-US",
  es: "es-ES",
  de: "de-DE",
  pt: "pt-BR",
  ar: "ar-SA",
};

const PLAYER_LANGS = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "de", label: "Deutsch" },
  { code: "pt", label: "Português" },
  { code: "ar", label: "العربية" },
];

export function VideoWorkspaceModal({
  video,
  targetLang,
  query,
  isSaved,
  onToggleSave,
  onLanguageChange,
  onClose,
}: {
  video: ViraltorVideoResult;
  targetLang: string;
  query: string;
  isSaved: boolean;
  onToggleSave: () => void;
  onLanguageChange?: (lang: string) => void;
  onClose: () => void;
}) {
  const [activeLang, setActiveLang] = useState(targetLang);
  const [study, setStudy] = useState<StudyGuide | null>(null);
  const [loadingStudy, setLoadingStudy] = useState(true);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    setActiveLang(targetLang);
  }, [targetLang]);

  // Charge la fiche d'apprentissage + script audio IA dès que la langue change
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

  // Ferme avec Échap
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
        {/* Barre haute du lecteur Viraltor */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-2.5 py-0.5 font-mono text-[10px] font-bold text-white">
                Score IA {video.scores.total}/100
              </span>
              <span className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                {video.channelTitle}
                {video.channelCreatedAt && (
                  <span className="ml-1.5 inline-flex items-center gap-1">
                    · <Calendar className="h-3 w-3" /> créée en{" "}
                    {new Date(video.channelCreatedAt).getFullYear()}
                  </span>
                )}
              </span>
            </div>
            <h2 className="mt-1 truncate font-display text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
              {video.translatedTitle}
            </h2>
          </div>

          <div className="flex items-center gap-2">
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
              {isSaved ? "Sauvegardée" : "Sauvegarder"}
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

        {/* Corps split-view : Lecteur vidéo intégré (gauche) + Panneau IA & Doublage (droite) */}
        <div className="grid flex-1 overflow-y-auto lg:grid-cols-12">
          {/* Colonne lecteur vidéo intégré */}
          <div className="flex flex-col border-b border-slate-200/80 p-4 sm:p-5 lg:col-span-7 lg:border-b-0 lg:border-r dark:border-slate-800">
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-lg">
              <iframe
                src={embedUrl}
                title={video.translatedTitle}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>

            {/* Info sous-titres + sélecteur de langue en direct dans le lecteur */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#0EA5E9]/25 bg-[#0EA5E9]/8 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0284C7] dark:text-[#38BDF8]">
                <Languages className="h-4 w-4" />
                Traduire la vidéo &amp; l&apos;audio en :
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={activeLang}
                  onChange={(e) => {
                    const next = e.target.value;
                    setActiveLang(next);
                    onLanguageChange?.(next);
                  }}
                  className="rounded-lg border border-[#0EA5E9]/40 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 focus:outline-none dark:bg-slate-900 dark:text-white"
                >
                  {PLAYER_LANGS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  (Origine : {video.originalLang})
                </span>
              </div>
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

          {/* Colonne droite : Fiche de cours traduite + Doublage Audio IA */}
          <div className="flex flex-col space-y-4 p-4 sm:p-5 lg:col-span-5">
            {/* Bloc Doublage Audio IA */}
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
                Écoute la synthèse vocale traduite en {activeLang.toUpperCase()} pendant que tu parcours la vidéo. Le doublage intégral synchronisé (voix studio IA) arrive en version PRO.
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

            {/* Fiche d'apprentissage générée par Groq IA */}
            <div className="flex-1 space-y-4">
              {loadingStudy ? (
                <div className="flex items-center gap-2.5 py-6 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
                  Génération de ta fiche de cours IA en {activeLang.toUpperCase()}...
                </div>
              ) : study ? (
                <>
                  <div>
                    <h3 className="flex items-center gap-1.5 font-display text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                      <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
                      Points clés à retenir
                    </h3>
                    <ul className="mt-2 space-y-2">
                      {study.keyTakeaways.map((pt, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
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
                        <li key={i} className="flex items-start gap-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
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
        </div>
      </div>
    </div>
  );
}
