"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Search,
  Globe,
  Sparkles,
  Flame,
  ThumbsUp,
  MessageSquare,
  Calendar,
  ExternalLink,
  Loader2,
  Moon,
  Sun,
  Languages,
  SlidersHorizontal,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  MinusCircle,
  Play,
  Bookmark,
  BookmarkCheck,
  Plus,
  History,
  Compass,
  Menu,
  X,
  Code2,
  Video,
  Briefcase,
  Palette,
  GraduationCap,
  TrendingUp,
  Zap,
  Clock,
} from "lucide-react";
import { ViraltorLogo } from "@/components/ViraltorLogo";
import { VideoWorkspaceModal } from "@/components/VideoWorkspaceModal";
import type { ViraltorSearchResponse, ViraltorVideoResult } from "@/lib/viraltor/types";

const LANG_OPTIONS = [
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

const DOMAINS = [
  {
    label: "Tech & IA",
    icon: Code2,
    prompt: "Construire une application IA complète de zéro",
    color: "text-[#2563EB] bg-[#2563EB]/10",
  },
  {
    label: "YouTube & Création",
    icon: Video,
    prompt: "Créer une chaîne YouTube faceless rentable",
    color: "text-red-500 bg-red-500/10",
  },
  {
    label: "Montage & Design",
    icon: Palette,
    prompt: "Apprendre le montage vidéo pro sur DaVinci Resolve",
    color: "text-[#0EA5E9] bg-[#0EA5E9]/10",
  },
  {
    label: "Business & E-com",
    icon: Briefcase,
    prompt: "Trouver des produits gagnants e-commerce et affiliation",
    color: "text-emerald-500 bg-emerald-500/10",
  },
  {
    label: "Productivité & Excel",
    icon: TrendingUp,
    prompt: "Maîtriser Excel avancé et automatisation",
    color: "text-amber-500 bg-amber-500/10",
  },
  {
    label: "Études & Langues",
    icon: GraduationCap,
    prompt: "Méthode scientifique pour apprendre l'anglais rapidement",
    color: "text-purple-500 bg-purple-500/10",
  },
];

type ChannelAgeFilter = "all" | "established" | "rising" | "new";
type RecencyFilter = "all" | "2y" | "90d";
type SortMode = "score" | "velocity" | "approval" | "comments";
type ViewMode = "explore" | "library";

function isWorldPrecursor(v: ViraltorVideoResult): boolean {
  return v.isTranslated && v.daysSincePublished <= 90 && v.viewsPerDay >= 1500;
}

const HISTORY_KEY = "viraltor.history.v1";
const SAVED_KEY = "viraltor.saved.v1";

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(".", ",")} M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} k`;
  return n.toLocaleString("fr-FR");
}

function fmtAge(days: number): string {
  if (days < 30) return `il y a ${days} j`;
  if (days < 365) return `il y a ${Math.round(days / 30)} mois`;
  const yrs = (days / 365).toFixed(1).replace(".", ",");
  return `il y a ${yrs} an${days >= 730 ? "s" : ""}`;
}

export default function ViraltorWorkspacePage() {
  const [view, setView] = useState<ViewMode>("explore");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [query, setQuery] = useState("");
  const [targetLang, setTargetLang] = useState("fr");
  const [worldwide, setWorldwide] = useState(true);
  const [loading, setLoading] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ViraltorSearchResponse | null>(null);
  const [dark, setDark] = useState(false);

  // Historique local + Bibliothèque (Favoris)
  const [history, setHistory] = useState<string[]>([]);
  const [savedVideos, setSavedVideos] = useState<ViraltorVideoResult[]>([]);
  const [activeVideo, setActiveVideo] = useState<ViraltorVideoResult | null>(null);

  // Critère 4 optionnel post-recherche : Date de création de la chaîne + Focus période
  const [channelAgeFilter, setChannelAgeFilter] = useState<ChannelAgeFilter>("all");
  const [recencyFilter, setRecencyFilter] = useState<RecencyFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("score");
  const [showOriginalMap, setShowOriginalMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      const h = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      if (Array.isArray(h)) setHistory(h.slice(0, 12));
      const s = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
      if (Array.isArray(s)) setSavedVideos(s);
    } catch {
      // ignore storage errors
    }
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  }

  function toggleSaveVideo(video: ViraltorVideoResult) {
    setSavedVideos((prev) => {
      const exists = prev.some((v) => v.videoId === video.videoId);
      const next = exists
        ? prev.filter((v) => v.videoId !== video.videoId)
        : [video, ...prev];
      try {
        localStorage.setItem(SAVED_KEY, JSON.stringify(next.slice(0, 50)));
      } catch {
        // ignore
      }
      return next;
    });
  }

  function isVideoSaved(videoId: string): boolean {
    return savedVideos.some((v) => v.videoId === videoId);
  }

  function resetSearch() {
    setView("explore");
    setData(null);
    setError(null);
    setQuery("");
    setSidebarOpen(false);
  }

  /** Changement de langue AUTONOME : retraduit instantanément tous les résultats affichés */
  async function handleLanguageChange(newLang: string) {
    setTargetLang(newLang);
    if (!data || data.results.length === 0) return;

    setTranslating(true);
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetLang: newLang,
          items: data.results.map((v) => ({
            videoId: v.videoId,
            originalTitle: v.originalTitle,
            aiSummary: v.aiSummary,
            sentimentReason: v.sentimentReason,
          })),
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          items?: {
            videoId: string;
            translatedTitle: string;
            aiSummary: string;
            sentimentReason: string;
          }[];
        };
        const map = new Map((json.items ?? []).map((i) => [i.videoId, i]));
        setData((prev) => {
          if (!prev) return prev;
          const updatedResults = prev.results.map((v) => {
            const tr = map.get(v.videoId);
            if (!tr) return v;
            return {
              ...v,
              translatedTitle: tr.translatedTitle || v.translatedTitle,
              aiSummary: tr.aiSummary || v.aiSummary,
              sentimentReason: tr.sentimentReason || v.sentimentReason,
              isTranslated:
                v.originalLang.toLowerCase() !== newLang.toLowerCase() ||
                (tr.translatedTitle || "").toLowerCase() !== v.originalTitle.toLowerCase(),
            };
          });
          return { ...prev, targetLang: newLang, results: updatedResults };
        });
        setActiveVideo((prev) => {
          if (!prev) return prev;
          const tr = map.get(prev.videoId);
          if (!tr) return prev;
          return {
            ...prev,
            translatedTitle: tr.translatedTitle || prev.translatedTitle,
            aiSummary: tr.aiSummary || prev.aiSummary,
            sentimentReason: tr.sentimentReason || prev.sentimentReason,
          };
        });
      }
    } catch {
      // non bloquant
    } finally {
      setTranslating(false);
    }
  }

  async function runSearch(customQuery?: string) {
    const q = (customQuery ?? query).trim();
    if (q.length < 2 || loading) return;
    if (customQuery) setQuery(customQuery);

    setView("explore");
    setSidebarOpen(false);
    setLoading(true);
    setError(null);
    setChannelAgeFilter("all");
    setRecencyFilter("all");
    setSortMode("score");

    // Enregistre dans l'historique récent
    setHistory((prev) => {
      const next = [q, ...prev.filter((item) => item.toLowerCase() !== q.toLowerCase())].slice(0, 12);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });

    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q, targetLang, worldwide }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.message ?? "Impossible d'analyser les vidéos YouTube.");
      }
      setData(json as ViraltorSearchResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Une erreur est survenue.");
    } finally {
      setLoading(false);
    }
  }

  const displayedResults = useMemo(() => {
    if (!data) return [];
    let list = [...data.results];

    if (channelAgeFilter === "established") {
      list = list.filter((v) => v.channelAgeYears !== null && v.channelAgeYears >= 3);
    } else if (channelAgeFilter === "rising") {
      list = list.filter((v) => v.channelAgeYears !== null && v.channelAgeYears < 3);
    } else if (channelAgeFilter === "new") {
      list = list.filter((v) => v.channelAgeYears !== null && v.channelAgeYears < 1.5);
    }

    if (recencyFilter === "2y") {
      list = list.filter((v) => v.daysSincePublished <= 730);
    } else if (recencyFilter === "90d") {
      list = list.filter((v) => v.daysSincePublished <= 90);
    }

    if (sortMode === "velocity") {
      list.sort((a, b) => b.viewsPerDay - a.viewsPerDay);
    } else if (sortMode === "approval") {
      list.sort((a, b) => b.likeRatioPct - a.likeRatioPct);
    } else if (sortMode === "comments") {
      list.sort((a, b) => b.commentCount - a.commentCount);
    } else {
      list.sort((a, b) => b.scores.total - a.scores.total);
    }
    return list;
  }, [data, channelAgeFilter, recencyFilter, sortMode]);

  const olikartorUrl =
    process.env.NEXT_PUBLIC_OLIKARTOR_URL || "https://olikartor-ai.vercel.app";

  return (
    <div className="relative flex min-h-screen overflow-x-hidden">
      {/* Halos d'ambiance */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 h-[460px] w-[820px] -translate-x-1/2 rounded-full bg-[#2563EB]/10 blur-[130px] dark:bg-[#2563EB]/20" />
        <div className="absolute right-0 top-1/3 h-[340px] w-[340px] rounded-full bg-[#0EA5E9]/10 blur-[110px]" />
      </div>

      {/* Backdrop mobile */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* === SIDEBAR SAAS GAUCHE (façon Perplexity / Linear) === */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 shrink-0 flex-col border-r border-slate-200/80 bg-white/95 backdrop-blur-xl transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 dark:border-slate-800/80 dark:bg-[#0B1120]/95 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Logo + Fermer mobile */}
        <div className="flex items-center justify-between border-b border-slate-200/70 px-4 py-4 dark:border-slate-800/80">
          <button type="button" onClick={resetSearch} className="text-left">
            <ViraltorLogo />
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
            aria-label="Fermer le menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action principale : Nouvelle recherche */}
        <div className="p-3.5">
          <button
            type="button"
            onClick={resetSearch}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-4 py-2.5 text-xs font-bold text-white shadow-md transition-opacity hover:opacity-95"
          >
            <Plus className="h-4 w-4" />
            Nouvelle recherche IA
          </button>
        </div>

        {/* Navigation principale */}
        <nav className="space-y-1 px-3">
          <button
            type="button"
            onClick={() => {
              setView("explore");
              setSidebarOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
              view === "explore"
                ? "bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#38BDF8]/15 dark:text-[#38BDF8]"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
            }`}
          >
            <Compass className="h-4 w-4" />
            Moteur de recherche IA
          </button>
          <button
            type="button"
            onClick={() => {
              setView("library");
              setSidebarOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
              view === "library"
                ? "bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#38BDF8]/15 dark:text-[#38BDF8]"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Bookmark className="h-4 w-4" />
              Ma Bibliothèque
            </span>
            {savedVideos.length > 0 && (
              <span className="rounded-full bg-[#2563EB] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                {savedVideos.length}
              </span>
            )}
          </button>
        </nav>

        {/* Historique récent */}
        <div className="mt-5 flex-1 overflow-y-auto px-3">
          <p className="flex items-center gap-1.5 px-2 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <History className="h-3 w-3" /> Recherches récentes
          </p>
          {history.length === 0 ? (
            <p className="mt-2 px-2 text-[11px] text-slate-400">
              Tes dernières recherches apparaîtront ici.
            </p>
          ) : (
            <ul className="mt-2 space-y-1">
              {history.map((item) => (
                <li key={item}>
                  <button
                    type="button"
                    onClick={() => runSearch(item)}
                    className="w-full truncate rounded-xl px-2.5 py-1.5 text-left text-xs text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white"
                  >
                    {item}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Pont écosystème Olikartor + Thème */}
        <div className="space-y-2.5 border-t border-slate-200/70 p-3.5 dark:border-slate-800/80">
          <a
            href={olikartorUrl}
            target="_blank"
            rel="noreferrer"
            className="block rounded-2xl border border-[#2563EB]/20 bg-gradient-to-br from-[#2563EB]/10 via-[#0EA5E9]/5 to-transparent p-3 transition-all hover:border-[#2563EB]/50"
          >
            <p className="flex items-center justify-between font-display text-xs font-extrabold text-slate-900 dark:text-white">
              Écosystème Olikartor
              <ArrowUpRight className="h-3.5 w-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
              Tu crées sur YouTube ? Monétise ta chaîne avec Olikartor.
            </p>
          </a>
          <button
            type="button"
            onClick={toggleTheme}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <span>{dark ? "Mode clair" : "Mode sombre"}</span>
            {dark ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </aside>

      {/* === ESPACE PRINCIPAL === */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar mobile */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200/70 bg-white/85 px-4 py-3 backdrop-blur-md lg:hidden dark:border-slate-800/80 dark:bg-[#070B14]/85">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-xl border border-slate-200 p-2 text-slate-700 dark:border-slate-800 dark:text-slate-200"
            aria-label="Ouvrir le menu"
          >
            <Menu className="h-4 w-4" />
          </button>
          <ViraltorLogo />
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-xl border border-slate-200 p-2 text-slate-700 dark:border-slate-800 dark:text-slate-200"
            aria-label="Thème"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-20 pt-8 sm:px-6 lg:px-8">
          {/* === VUE BIBLIOTHÈQUE === */}
          {view === "library" ? (
            <section className="space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl dark:text-white">
                    Ma Bibliothèque Viraltor
                  </h1>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Retrouve tes meilleures solutions sauvegardées et regarde-les directement ici avec fiche IA.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView("explore")}
                  className="btn-viraltor text-xs"
                >
                  Nouvelle recherche
                </button>
              </div>

              {savedVideos.length === 0 ? (
                <div className="glass-card p-10 text-center">
                  <Bookmark className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
                    Aucune solution sauvegardée pour l&apos;instant
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Lance une recherche et clique sur le signet pour conserver les meilleures formations ici.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {savedVideos.map((video, idx) => (
                    <ResultCard
                      key={video.videoId}
                      video={video}
                      rank={idx + 1}
                      isSaved={true}
                      showOriginal={Boolean(showOriginalMap[video.videoId])}
                      onWatchHere={() => setActiveVideo(video)}
                      onToggleSave={() => toggleSaveVideo(video)}
                      onToggleOriginal={() =>
                        setShowOriginalMap((prev) => ({
                          ...prev,
                          [video.videoId]: !prev[video.videoId],
                        }))
                      }
                    />
                  ))}
                </div>
              )}
            </section>
          ) : (
            <>
              {/* === HERO + BARRE DE RECHERCHE IA === */}
              <section className={data ? "" : "mx-auto max-w-3xl py-4 text-center"}>
                {!data && (
                  <>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/20 bg-[#2563EB]/8 px-3.5 py-1 font-mono text-[11px] font-semibold text-[#2563EB] dark:border-[#38BDF8]/30 dark:bg-[#38BDF8]/10 dark:text-[#38BDF8]">
                      <Sparkles className="h-3.5 w-3.5" />
                      Lecteur intégré · Traduction IA · Score mondial 0–100
                    </span>
                    <h1 className="mt-4 font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
                      Trouve et regarde{" "}
                      <span className="bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] bg-clip-text text-transparent">
                        LA meilleure solution
                      </span>{" "}
                      YouTube au monde.
                    </h1>
                    <p className="mx-auto mt-3 max-w-2xl text-sm text-slate-600 sm:text-base dark:text-slate-400">
                      Fini les heures perdues : Viraltor classe les meilleures formations mondiales par{" "}
                      <strong className="text-slate-900 dark:text-slate-200">vues/période</strong>,{" "}
                      <strong className="text-slate-900 dark:text-slate-200">ratio likes/dislikes</strong> et{" "}
                      <strong className="text-slate-900 dark:text-slate-200">sentiment IA des commentaires</strong> — à regarder directement ici.
                    </p>
                  </>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runSearch();
                  }}
                  className="glass-card mt-6 p-2.5 sm:p-3"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Que veux-tu apprendre ou résoudre aujourd'hui ?"
                        className="w-full rounded-2xl bg-transparent py-3 pl-11 pr-3 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-base dark:text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading || query.trim().length < 2}
                      className="btn-viraltor shrink-0"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Analyse IA...
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" />
                          Analyser YouTube
                        </>
                      )}
                    </button>
                  </div>

                  {/* Options multilingues */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 px-2 pt-2.5 text-xs dark:border-slate-800">
                    <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={worldwide}
                        onChange={(e) => setWorldwide(e.target.checked)}
                        className="h-4 w-4 rounded accent-[#2563EB]"
                      />
                      <Globe className="h-3.5 w-3.5 text-[#0EA5E9]" />
                      Recherche mondiale (EN, FR, ES…) + traduction auto
                    </label>

                    <div className="flex items-center gap-2">
                      <Languages className="h-3.5 w-3.5 text-slate-400" />
                      <span className="text-slate-500 dark:text-slate-400">Langue :</span>
                      <select
                        value={targetLang}
                        onChange={(e) => handleLanguageChange(e.target.value)}
                        disabled={translating}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {LANG_OPTIONS.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                      {translating && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] dark:text-[#38BDF8]">
                          <Loader2 className="h-3 w-3 animate-spin" /> Traduction IA…
                        </span>
                      )}
                    </div>
                  </div>
                </form>

                {/* Explorer par domaines (écran d'accueil SaaS) */}
                {!data && !loading && (
                  <div className="mt-8 text-left">
                    <p className="mb-3 font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      Explorer par domaine
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {DOMAINS.map((d) => (
                        <button
                          key={d.label}
                          type="button"
                          onClick={() => runSearch(d.prompt)}
                          className="glass-card group flex items-center gap-3 p-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-[#2563EB]/40"
                        >
                          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${d.color}`}>
                            <d.icon className="h-5 w-5" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-display text-xs font-extrabold text-slate-900 group-hover:text-[#2563EB] dark:text-white dark:group-hover:text-[#38BDF8]">
                              {d.label}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {d.prompt}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Chargement */}
              {loading && (
                <div className="glass-card mt-8 p-8 text-center">
                  <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#2563EB]" />
                  <p className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
                    Viraltor scanne YouTube dans le monde entier…
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Traduction multilingue · Vélocité vues/période · Ratio likes/dislikes · Analyse IA des commentaires
                  </p>
                </div>
              )}

              {/* Erreur */}
              {error && (
                <div className="mt-6 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-400">
                  ⚠️ {error}
                </div>
              )}

              {/* Résultats + Critère 4 optionnel post-recherche */}
              {data && !loading && (
                <section className="mt-6 space-y-5">
                  <div className="glass-card p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                          {displayedResults.length} meilleure{displayedResults.length > 1 ? "s" : ""} solution
                          {displayedResults.length > 1 ? "s" : ""} pour « {data.query} »
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Scanné en :{" "}
                          {data.searchedQueries.map((sq, i) => (
                            <span
                              key={i}
                              className="mr-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800"
                            >
                              {sq.lang.toUpperCase()}: {sq.query}
                            </span>
                          ))}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">Trier :</span>
                        <select
                          value={sortMode}
                          onChange={(e) => setSortMode(e.target.value as SortMode)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <option value="score">Score Viraltor (Global)</option>
                          <option value="velocity">Vélocité (Vues/jour)</option>
                          <option value="approval">Ratio Likes/Dislikes</option>
                          <option value="comments">Nb. Commentaires</option>
                        </select>
                      </div>
                    </div>

                    {/* Critère 4 optionnel post-recherche */}
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3.5 dark:border-slate-800">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-[#2563EB]" />
                        Option pour trancher — Date de création de la chaîne :
                      </span>
                      {(
                        [
                          { id: "all", label: "Toutes les chaînes" },
                          { id: "established", label: "Chaînes établies (> 3 ans)" },
                          { id: "rising", label: "Nouvelles pépites (< 3 ans)" },
                          { id: "new", label: "Très récentes (< 18 mois)" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setChannelAgeFilter(opt.id)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${
                            channelAgeFilter === opt.id
                              ? "bg-[#2563EB] text-white shadow-sm"
                              : "border border-slate-200 bg-white text-slate-600 hover:border-[#2563EB]/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {/* Focus Période (optionnel, zéro biais pays) */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                        <Clock className="h-3.5 w-3.5 text-[#0EA5E9]" />
                        Période des solutions :
                      </span>
                      {(
                        [
                          { id: "all", label: "Toute période" },
                          { id: "2y", label: "Focus 2 dernières années" },
                          { id: "90d", label: "⚡ Tendances 90 jours" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setRecencyFilter(opt.id)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${
                            recencyFilter === opt.id
                              ? "bg-[#0EA5E9] text-white shadow-sm"
                              : "border border-slate-200 bg-white text-slate-600 hover:border-[#0EA5E9]/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Verdict Mondial IA (#1 gagnant) */}
                  {displayedResults.length > 0 && (
                    <div className="rounded-2xl border border-[#2563EB]/25 bg-gradient-to-r from-[#2563EB]/10 via-[#0EA5E9]/8 to-transparent p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#2563EB] dark:text-[#38BDF8]">
                            <Sparkles className="h-3.5 w-3.5" />
                            Verdict Mondial IA · Solution #1 recommandée ({displayedResults[0].scores.total}/100)
                          </span>
                          <p className="mt-1 font-display text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                            {displayedResults[0].translatedTitle}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                            Domine par sa vélocité ({fmtNum(displayedResults[0].viewsPerDay)} vues/j), {displayedResults[0].likeRatioPct} % d&apos;approbation · Origine {displayedResults[0].originalLang}.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveVideo(displayedResults[0])}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-4 py-2.5 text-xs font-bold text-white shadow-md transition-opacity hover:opacity-95"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          Regarder + Gemini
                        </button>
                      </div>
                    </div>
                  )}

                  {displayedResults.length === 0 ? (
                    <div className="glass-card p-8 text-center text-sm text-slate-500">
                      Aucune vidéo ne correspond à ce filtre d&apos;âge de chaîne. Clique sur « Toutes les chaînes ».
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {displayedResults.map((video, idx) => (
                        <ResultCard
                          key={video.videoId}
                          video={video}
                          rank={idx + 1}
                          isSaved={isVideoSaved(video.videoId)}
                          showOriginal={Boolean(showOriginalMap[video.videoId])}
                          onWatchHere={() => setActiveVideo(video)}
                          onToggleSave={() => toggleSaveVideo(video)}
                          onToggleOriginal={() =>
                            setShowOriginalMap((prev) => ({
                              ...prev,
                              [video.videoId]: !prev[video.videoId],
                            }))
                          }
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>

      {/* === LECTEUR INTÉGRÉ VIRALTOR + FICHE IA + AUDIO/DOUBLAGE + TUTEUR Q&A === */}
      {activeVideo && (
        <VideoWorkspaceModal
          video={activeVideo}
          targetLang={targetLang}
          query={data?.query ?? query}
          isSaved={isVideoSaved(activeVideo.videoId)}
          enableAiChat={true}
          onToggleSave={() => toggleSaveVideo(activeVideo)}
          onLanguageChange={handleLanguageChange}
          onClose={() => setActiveVideo(null)}
        />
      )}
    </div>
  );
}

function ResultCard({
  video,
  rank,
  isSaved,
  showOriginal,
  onWatchHere,
  onToggleSave,
  onToggleOriginal,
}: {
  video: ViraltorVideoResult;
  rank: number;
  isSaved: boolean;
  showOriginal: boolean;
  onWatchHere: () => void;
  onToggleSave: () => void;
  onToggleOriginal: () => void;
}) {
  const sentimentMeta =
    video.sentiment === "positive"
      ? {
          label: "Positif",
          Icon: CheckCircle2,
          cls: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
        }
      : video.sentiment === "negative"
        ? {
            label: "Négatif",
            Icon: AlertCircle,
            cls: "bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25",
          }
        : {
            label: "Mitigé",
            Icon: MinusCircle,
            cls: "bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25",
          };

  return (
    <article className="glass-card overflow-hidden p-4 transition-all hover:border-[#2563EB]/40 sm:p-5">
      <div className="grid gap-5 md:grid-cols-12">
        {/* Miniature cliquable → ouvre le lecteur intégré Viraltor */}
        <div className="md:col-span-4">
          <button
            type="button"
            onClick={onWatchHere}
            className="group relative block aspect-video w-full overflow-hidden rounded-2xl bg-slate-200 text-left dark:bg-slate-800"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={video.thumbnailUrl}
              alt={video.translatedTitle}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition-opacity group-hover:opacity-100">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#2563EB] text-white shadow-xl">
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              </span>
            </div>
            <span
              className={`absolute left-2.5 top-2.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-bold text-white shadow ${
                rank === 1
                  ? "bg-gradient-to-r from-[#2563EB] to-[#0EA5E9]"
                  : "bg-slate-900/80 backdrop-blur"
              }`}
            >
              #{rank} {rank === 1 ? "Meilleure solution" : ""}
            </span>
            {video.durationLabel && (
              <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                {video.durationLabel}
              </span>
            )}
          </button>
        </div>

        {/* Détails + 3 critères + boutons d'action */}
        <div className="flex flex-col justify-between md:col-span-8">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {video.originalLang}
                  </span>
                  {isWorldPrecursor(video) && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                      <Zap className="h-3 w-3" />
                      Précurseur mondial
                    </span>
                  )}
                  {video.isTranslated && (
                    <button
                      type="button"
                      onClick={onToggleOriginal}
                      className="inline-flex items-center gap-1 rounded-md bg-[#0EA5E9]/12 px-2 py-0.5 text-[10px] font-bold text-[#0EA5E9] hover:bg-[#0EA5E9]/20"
                    >
                      <Languages className="h-3 w-3" />
                      {showOriginal ? "Voir traduction IA" : "Traduit auto · voir original"}
                    </button>
                  )}
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {video.channelTitle}
                    {video.channelCreatedAt && (
                      <span className="ml-1.5 inline-flex items-center gap-1 text-[11px] text-slate-400">
                        · <Calendar className="h-3 w-3" /> créée en{" "}
                        {new Date(video.channelCreatedAt).getFullYear()}
                        {video.channelAgeYears !== null ? ` (${video.channelAgeYears} ans)` : ""}
                      </span>
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onWatchHere}
                  className="text-left font-display text-base font-extrabold leading-snug text-slate-900 hover:text-[#2563EB] sm:text-lg dark:text-white dark:hover:text-[#38BDF8]"
                >
                  {showOriginal ? video.originalTitle : video.translatedTitle}
                </button>
              </div>

              <div className="shrink-0 rounded-2xl border border-[#2563EB]/25 bg-[#2563EB]/8 px-3 py-1.5 text-center dark:border-[#38BDF8]/30 dark:bg-[#38BDF8]/10">
                <p className="font-mono text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Score IA
                </p>
                <p className="font-display text-2xl font-extrabold tabular-nums text-[#2563EB] dark:text-[#38BDF8]">
                  {video.scores.total}
                  <span className="text-xs font-semibold opacity-60">/100</span>
                </p>
              </div>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
              {video.aiSummary}
            </p>
          </div>

          {/* 3 critères */}
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/70">
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Flame className="h-3 w-3 text-[#2563EB]" /> Vélocité (50 %)
              </p>
              <p className="mt-0.5 font-mono text-xs font-bold text-slate-900 dark:text-white">
                {fmtNum(video.viewsPerDay)} vues/jour
              </p>
              <p className="text-[10px] text-slate-500">
                {fmtNum(video.viewCount)} vues · {fmtAge(video.daysSincePublished)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/70">
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <ThumbsUp className="h-3 w-3 text-emerald-500" /> Approbation (25 %)
              </p>
              <p className="mt-0.5 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                {video.likeRatioPct} % positif
              </p>
              <p className="text-[10px] text-slate-500">
                {fmtNum(video.likeCount)} likes
                {video.dislikeCount !== null ? ` · ${fmtNum(video.dislikeCount)} dislikes` : " · ratio engagement"}
              </p>
            </div>

            <div className={`rounded-2xl border px-3 py-2 ${sentimentMeta.cls}`}>
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider">
                <sentimentMeta.Icon className="h-3 w-3" /> Avis IA · {sentimentMeta.label}
              </p>
              <p className="mt-0.5 line-clamp-1 text-[11px] font-semibold">
                {video.sentimentReason}
              </p>
              <p className="text-[10px] opacity-80">
                {fmtNum(video.commentCount)} commentaires
              </p>
            </div>
          </div>

          {/* Actions : Regarder DANS Viraltor + Sauvegarder + Ouvrir sur YouTube */}
          <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onToggleSave}
              aria-label={isSaved ? "Retirer de la bibliothèque" : "Sauvegarder"}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                isSaved
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "border-slate-200 bg-white text-slate-600 hover:border-[#2563EB]/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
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
              Ouvrir sur YouTube
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={onWatchHere}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-4 py-2 text-xs font-bold text-white shadow-md transition-opacity hover:opacity-95"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Regarder + Gemini
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
