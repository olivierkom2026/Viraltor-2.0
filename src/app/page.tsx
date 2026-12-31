"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
  Trash2,
  PanelLeftClose,
  PanelLeftOpen,
  LogIn,
  LogOut,
  Crown,
  Cloud,
} from "lucide-react";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { ViraltorLogo } from "@/components/ViraltorLogo";
import { VideoWorkspaceModal } from "@/components/VideoWorkspaceModal";
import { AuthModal } from "@/components/AuthModal";
import type { ViraltorSearchResponse, ViraltorVideoResult } from "@/lib/viraltor/types";
import { detectBrowserLang, getDict, type ViraltorDict } from "@/lib/viraltor/i18n";
import { getAuthDict } from "@/lib/viraltor/auth-i18n";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";
import {
  fetchCloudState,
  mergeLocalToCloud,
  cloudUpsertSaved,
  cloudDeleteSaved,
  cloudUpsertSearch,
  cloudDeleteSearch,
  cloudUpsertWatch,
  cloudDeleteWatch,
  cloudClearAllHistory,
  type ViraltorUserProfile,
} from "@/lib/viraltor/cloud-sync";
import {
  TRANSLATE_CHUNK_SIZE,
  TRANSLATE_PARALLEL_CHUNKS,
  applyTranslations,
  chunkArray,
  isTitleTranslated,
  planTranslation,
  translationCacheKey,
  type TranslatedFields,
} from "@/lib/viraltor/translate";
import {
  LEGACY_HISTORY_KEY,
  SEARCH_HISTORY_KEY,
  WATCH_HISTORY_KEY,
  addSearchHistory,
  addWatchHistory,
  parseSearchHistory,
  parseWatchHistory,
  removeSearchHistory,
  removeWatchHistory,
  type SearchHistoryEntry,
  type WatchHistoryEntry,
} from "@/lib/viraltor/history";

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
type ViewMode = "explore" | "library" | "history";

function isWorldPrecursor(v: ViraltorVideoResult): boolean {
  return v.isTranslated && v.daysSincePublished <= 90 && v.viewsPerDay >= 1500;
}

const SAVED_KEY = "viraltor.saved.v1";
const SIDEBAR_COLLAPSED_KEY = "viraltor.sidebar.collapsed.v1";

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(".", ",")} M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} k`;
  return n.toLocaleString("fr-FR");
}

function fmtAge(days: number, t: ViraltorDict): string {
  if (days < 30) return t.agoDays(days);
  if (days < 365) return t.agoMonths(Math.round(days / 30));
  const yrs = (days / 365).toFixed(1).replace(".", ",");
  return t.agoYears(yrs);
}

export default function ViraltorWorkspacePage() {
  const [view, setView] = useState<ViewMode>("explore");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Authentification Supabase + Profil Cloud
  const [authUser, setAuthUser] = useState<SupabaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<ViraltorUserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authExternalError, setAuthExternalError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [selectedLang, setSelectedLang] = useState<string>("original");
  const [uiLang, setUiLang] = useState<string>("fr");
  const t = getDict(uiLang);
  const authT = getAuthDict(uiLang);
  const [worldwide, setWorldwide] = useState(true);
  const [loading, setLoading] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translateProgress, setTranslateProgress] = useState<{ done: number; total: number } | null>(null);
  const [translateIncomplete, setTranslateIncomplete] = useState(0);
  // Cache des traductions par vidéo+langue : revenir à une langue déjà
  // traduite est instantané, et seuls les titres manquants sont demandés.
  const translationCacheRef = useRef(new Map<string, TranslatedFields>());
  const translateRequestRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ViraltorSearchResponse | null>(null);
  const [dark, setDark] = useState(false);

  // Historique local (recherches + visionnage) + Bibliothèque (Favoris)
  const [searchHistory, setSearchHistory] = useState<SearchHistoryEntry[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryEntry[]>([]);
  const [savedVideos, setSavedVideos] = useState<ViraltorVideoResult[]>([]);
  const [activeVideo, setActiveVideo] = useState<ViraltorVideoResult | null>(null);

  // Critère 4 optionnel post-recherche : Date de création de la chaîne + Focus période
  const [channelAgeFilter, setChannelAgeFilter] = useState<ChannelAgeFilter>("all");
  const [recencyFilter, setRecencyFilter] = useState<RecencyFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("score");
  const [visibleCount, setVisibleCount] = useState<number>(12);
  const [showOriginalMap, setShowOriginalMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const detected = detectBrowserLang();
    if (detected) setUiLang(detected);

    // Afficher toute erreur OAuth/Email revenue dans l'URL (ne jamais échouer en silence)
    try {
      const params = new URLSearchParams(window.location.search);
      const authErr = params.get("auth_error") || params.get("error");
      const authMsg = params.get("msg") || params.get("error_description");
      if (authErr || authMsg) {
        setAuthExternalError(authMsg || authErr);
        setAuthModalOpen(true);
        params.delete("auth_error");
        params.delete("error");
        params.delete("error_code");
        params.delete("error_description");
        params.delete("msg");
        const cleanQs = params.toString();
        window.history.replaceState(
          {},
          "",
          window.location.pathname + (cleanQs ? `?${cleanQs}` : "")
        );
      }
    } catch {
      // ignore
    }
    let initialSearches: SearchHistoryEntry[] = [];
    let initialWatches: WatchHistoryEntry[] = [];
    let initialSaved: ViraltorVideoResult[] = [];
    try {
      if (localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1") {
        setSidebarCollapsed(true);
      }
      // Historique v2, avec migration de l'ancienne liste de requêtes v1
      const legacyRaw = localStorage.getItem(LEGACY_HISTORY_KEY);
      initialSearches = parseSearchHistory(
        localStorage.getItem(SEARCH_HISTORY_KEY) ?? legacyRaw
      );
      setSearchHistory(initialSearches);
      if (legacyRaw && !localStorage.getItem(SEARCH_HISTORY_KEY)) {
        // Migration définitive v1 -> v2 : les anciennes entrées gardent
        // at=0/resultCount=null (affichées « recherche antérieure »),
        // toutes les nouvelles portent date + nombre de solutions.
        try {
          localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(initialSearches));
          localStorage.removeItem(LEGACY_HISTORY_KEY);
        } catch { /* ignore */ }
      }
      initialWatches = parseWatchHistory(localStorage.getItem(WATCH_HISTORY_KEY));
      setWatchHistory(initialWatches);
      const s = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
      if (Array.isArray(s)) {
        initialSaved = s;
        setSavedVideos(s);
      }
    } catch {
      // ignore storage errors
    }

    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    let active = true;
    const hydrateUser = async (user: SupabaseUser | null) => {
      if (!active) return;
      setAuthUser(user);
      if (!user) {
        setUserProfile(null);
        return;
      }
      try {
        await mergeLocalToCloud(supabase, user.id, initialSaved, initialSearches, initialWatches);
        const cloud = await fetchCloudState(supabase, user.id);
        if (!active) return;
        setUserProfile(cloud.profile);
        if (cloud.saved.length > 0) {
          setSavedVideos(cloud.saved);
          try {
            localStorage.setItem(SAVED_KEY, JSON.stringify(cloud.saved.slice(0, 50)));
          } catch {
            // ignore
          }
        }
        if (cloud.searchHistory.length > 0) {
          setSearchHistory(cloud.searchHistory);
          try {
            localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(cloud.searchHistory));
          } catch {
            // ignore
          }
        }
        if (cloud.watchHistory.length > 0) {
          setWatchHistory(cloud.watchHistory);
          try {
            localStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(cloud.watchHistory));
          } catch {
            // ignore
          }
        }
      } catch {
        // non-blocking cloud sync fallback
      }
    };

    void supabase.auth.getSession().then(({ data: sessionData }) => {
      void hydrateUser(sessionData.session?.user ?? null);
    });

    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      void hydrateUser(session?.user ?? null);
    });

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, []);

  function toggleSidebarCollapsed() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

  async function handleSignOut() {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    setAuthUser(null);
    setUserProfile(null);
  }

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
      if (authUser) {
        const supabase = getSupabaseBrowserClient();
        if (supabase) {
          void (exists
            ? cloudDeleteSaved(supabase, authUser.id, video.videoId)
            : cloudUpsertSaved(supabase, authUser.id, video));
        }
      }
      return next;
    });
  }

  function isVideoSaved(videoId: string): boolean {
    return savedVideos.some((v) => v.videoId === videoId);
  }

  function persistSearchHistory(next: SearchHistoryEntry[]) {
    setSearchHistory(next);
    try {
      localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // ignore (quota / navigation privée)
    }
  }

  function persistWatchHistory(next: WatchHistoryEntry[]) {
    setWatchHistory(next);
    try {
      localStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(next));
    } catch {
      // ignore (quota / navigation privée)
    }
  }

  /** Ouvre une solution et l'enregistre dans l'historique de visionnage. */
  function openVideo(video: ViraltorVideoResult) {
    const entry: WatchHistoryEntry = {
      video,
      at: Date.now(),
      dubLang: selectedLang === "original" ? uiLang : selectedLang,
      query: data?.query ?? (query.trim() || undefined),
    };
    persistWatchHistory(addWatchHistory(watchHistory, entry));
    if (authUser) {
      const supabase = getSupabaseBrowserClient();
      if (supabase) void cloudUpsertWatch(supabase, authUser.id, entry);
    }
    setActiveVideo(video);
  }

  function clearHistory() {
    persistSearchHistory([]);
    persistWatchHistory([]);
    try {
      localStorage.removeItem(LEGACY_HISTORY_KEY);
    } catch {
      // ignore
    }
    if (authUser) {
      const supabase = getSupabaseBrowserClient();
      if (supabase) void cloudClearAllHistory(supabase, authUser.id);
    }
  }

  function fmtHistoryDate(at: number): string {
    if (!at) return "";
    try {
      return new Intl.DateTimeFormat(uiLang, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(at));
    } catch {
      return new Date(at).toLocaleString();
    }
  }

  function resetSearch() {
    setView("explore");
    setData(null);
    setError(null);
    setQuery("");
    setSidebarOpen(false);
  }

  /** Changement de langue AUTONOME : dictionnaire 0 ms + mode Original YouTube ou traduction IA.
   *  Traduit TOUTES les solutions affichées (jusqu'à 50), par lots progressifs
   *  avec cache par vidéo+langue et retry des échecs — jamais limité à une partie. */
  async function handleLanguageChange(newLang: string) {
    setSelectedLang(newLang);
    if (newLang === "original") {
      // Retour instantané aux titres originaux YouTube (0 ms, aucun appel API)
      translateRequestRef.current += 1;
      setTranslating(false);
      setTranslateProgress(null);
      return;
    }
    setUiLang(newLang);
    if (!data || data.results.length === 0) return;
    await translateResults(data.results, newLang);
  }

  /**
   * Traduit TOUTES les solutions dans `newLang` : changement de langue,
   * mais aussi nouvelle recherche lancée avec une langue déjà sélectionnée
   * (test live : titres EN + badge alors que FR était choisi). Les
   * résultats déjà traduits par la recherche alimentent le cache, seuls
   * les manquants sont demandés. Titres, résumés IA et avis sont traduits
   * ensemble, jamais un mélange de langues.
   */
  async function translateResults(allResults: ViraltorVideoResult[], newLang: string) {
    const requestId = ++translateRequestRef.current;
    for (const r of allResults) {
      const key = translationCacheKey(r.videoId, newLang);
      if (
        !translationCacheRef.current.has(key) &&
        (isTitleTranslated(r, newLang) || r.translatedLang === newLang) &&
        r.aiSummary.trim()
      ) {
        translationCacheRef.current.set(key, {
          videoId: r.videoId,
          translatedTitle: r.translatedTitle,
          aiSummary: r.aiSummary,
          sentimentReason: r.sentimentReason,
        });
      }
    }
    const { cached, missing } = planTranslation(allResults, translationCacheRef.current, newLang);

    const applyMap = (map: Map<string, TranslatedFields>) => {
      if (map.size === 0) return;
      setData((prev) =>
        prev ? { ...prev, targetLang: newLang, results: applyTranslations(prev.results, map, newLang) } : prev
      );
      setActiveVideo((prev) => (prev ? applyTranslations([prev], map, newLang)[0] : prev));
      setSavedVideos((prev) => applyTranslations(prev, map, newLang));
      setWatchHistory((prev) =>
        prev.map((e) => ({ ...e, video: applyTranslations([e.video], map, newLang)[0] }))
      );
    };

    // 1) Ce qui est déjà en cache s'affiche immédiatement.
    applyMap(cached);
    if (missing.length === 0) return;

    setTranslating(true);
    setTranslateIncomplete(0);
    let done = cached.size;
    setTranslateProgress({ done, total: allResults.length });

    const fetchChunk = async (
      chunk: typeof missing
    ): Promise<Map<string, TranslatedFields>> => {
      const map = new Map<string, TranslatedFields>();
      let pending = chunk;
      // Un retry ciblé sur les seuls éléments manquants/échoués.
      for (let attempt = 0; attempt < 2 && pending.length > 0; attempt++) {
        try {
          const res = await fetch("/api/translate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              targetLang: newLang,
              items: pending.map((v) => ({
                videoId: v.videoId,
                originalTitle: v.originalTitle,
                aiSummary: v.aiSummary.trim() ? v.aiSummary : v.originalTitle,
                sentimentReason: v.sentimentReason,
              })),
            }),
          });
          if (!res.ok && attempt === 0) continue;
          const json = (await res.json().catch(() => ({}))) as { items?: TranslatedFields[] };
          for (const item of json.items ?? []) {
            // Titre ET résumé exigés : sinon l'ancien résumé (autre langue)
            // resterait affiché ; l'élément repart en retry ciblé.
            if (item?.videoId && item.translatedTitle && item.aiSummary?.trim()) {
              map.set(item.videoId, item);
            }
          }
        } catch {
          // non bloquant : le retry ci-dessus couvre l'échec réseau ponctuel
        }
        pending = pending.filter((v) => !map.has(v.videoId));
      }
      return map;
    };

    try {
      // Tours de complétion : tant qu'il manque des titres, on réessaie
      // les seuls manquants en lots plus petits (retest live : 2/12
      // titres restés EN après la « fin » de la traduction ES).
      let pending = missing;
      for (let round = 0; round < 3 && pending.length > 0; round++) {
        if (translateRequestRef.current !== requestId) return;
        const chunks = chunkArray(pending, round === 0 ? TRANSLATE_CHUNK_SIZE : 4);
        let cursor = 0;
        const worker = async () => {
          while (cursor < chunks.length) {
            if (translateRequestRef.current !== requestId) return;
            const chunk = chunks[cursor++];
            const map = await fetchChunk(chunk);
            if (translateRequestRef.current !== requestId) return;
            map.forEach((fields, videoId) => {
              translationCacheRef.current.set(translationCacheKey(videoId, newLang), fields);
            });
            done += map.size;
            setTranslateProgress({ done, total: allResults.length });
            applyMap(map);
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(TRANSLATE_PARALLEL_CHUNKS, chunks.length) }, worker)
        );
        pending = pending.filter(
          (v) => !translationCacheRef.current.has(translationCacheKey(v.videoId, newLang))
        );
        if (pending.length > 0 && round < 2) {
          await new Promise((r) => setTimeout(r, 1000 * (round + 1)));
        }
      }
      if (translateRequestRef.current === requestId) {
        setTranslateIncomplete(pending.length);
      }
    } finally {
      if (translateRequestRef.current === requestId) {
        setTranslating(false);
        setTranslateProgress(null);
      }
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
    setVisibleCount(12);

    try {
      const effectiveLang = selectedLang === "original" ? uiLang : selectedLang;
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q, targetLang: effectiveLang, worldwide }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.message ?? "Impossible d'analyser les vidéos YouTube.");
      }
      const response = json as ViraltorSearchResponse;
      setData(response);
      // Lien YouTube collé : ouvrir directement la vidéo exacte
      // (Fiche IA & Audio). Ajout à part : une recherche texte
      // n'a jamais de directVideoId, son principe est inchangé.
      if (response.directVideoId) {
        const exact = response.results.find(
          (v) => v.videoId === response.directVideoId
        );
        if (exact) {
          openVideo(exact);
        } else {
          setError(t.linkNotFound);
        }
      }
      // Langue déjà sélectionnée : appliquer d'emblée à toutes les
      // solutions (la recherche ne traduit en IA que le top analysé).
      if (selectedLang !== "original" && response.results.length > 0) {
        void translateResults(response.results, selectedLang);
      }
      // Historique des recherches : requête, date, nombre de solutions
      persistSearchHistory(
        addSearchHistory(searchHistory, {
          query: q,
          at: Date.now(),
          resultCount: response.results.length,
          lang: effectiveLang,
          worldwide,
        })
      );
      if (authUser) {
        const supabase = getSupabaseBrowserClient();
        if (supabase) void cloudUpsertSearch(supabase, authUser.id, q, response.results.length);
      }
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
    <div dir={t.dir ?? "ltr"} className="relative flex min-h-screen overflow-x-hidden">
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

      {/* === SIDEBAR SAAS GAUCHE RÉTRACTABLE (façon Olikartor / Linear) === */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(18rem,100vw)] shrink-0 flex-col border-r border-slate-200/80 bg-white/95 backdrop-blur-xl transition-all duration-200 ease-out lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 dark:border-slate-800/80 dark:bg-[#0B1120]/95 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        } ${sidebarCollapsed ? "lg:w-[76px]" : "lg:w-72"}`}
      >
        {/* Logo + Bouton Hamburger / Réduire Pro */}
        <div
          className={`flex items-center border-b border-slate-200/70 py-4 dark:border-slate-800/80 ${
            sidebarCollapsed ? "justify-center px-2 lg:flex-col lg:gap-2.5" : "justify-between px-4"
          }`}
        >
          <button type="button" onClick={resetSearch} className="text-left" title="Viraltor">
            <ViraltorLogo compact={sidebarCollapsed} />
          </button>
          <div className="flex items-center gap-1">
            {/* Bouton rétractable Desktop (façon Olikartor / grands SaaS) */}
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              title={sidebarCollapsed ? authT.expandMenu : authT.collapseMenu}
              aria-label={sidebarCollapsed ? authT.expandMenu : authT.collapseMenu}
              aria-expanded={!sidebarCollapsed}
              className="hidden min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5 text-slate-500 transition-colors hover:border-[#2563EB]/40 hover:bg-[#2563EB]/10 hover:text-[#2563EB] lg:inline-flex dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400 dark:hover:border-[#38BDF8]/40 dark:hover:text-[#38BDF8]"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            {/* Fermer mobile */}
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
              aria-label={t.closeMenuLabel}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Action principale : Nouvelle recherche */}
        <div className={sidebarCollapsed ? "px-3 py-3.5" : "p-3.5"}>
          <button
            type="button"
            onClick={resetSearch}
            title={t.newSearchBtn}
            className={`flex w-full items-center justify-center rounded-2xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] py-2.5 text-xs font-bold text-white shadow-md transition-opacity hover:opacity-95 ${
              sidebarCollapsed ? "px-0" : "gap-2 px-4"
            }`}
          >
            <Plus className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{t.newSearchBtn}</span>}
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
            title={t.navExplore}
            className={`flex w-full items-center rounded-xl py-2.5 text-xs font-semibold transition-colors ${
              sidebarCollapsed ? "justify-center px-0" : "gap-2.5 px-3"
            } ${
              view === "explore"
                ? "bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#38BDF8]/15 dark:text-[#38BDF8]"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
            }`}
          >
            <Compass className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{t.navExplore}</span>}
          </button>
          <button
            type="button"
            onClick={() => {
              setView("library");
              setSidebarOpen(false);
            }}
            title={t.navLibrary}
            className={`relative flex w-full items-center rounded-xl py-2.5 text-xs font-semibold transition-colors ${
              sidebarCollapsed ? "justify-center px-0" : "justify-between px-3"
            } ${
              view === "library"
                ? "bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#38BDF8]/15 dark:text-[#38BDF8]"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Bookmark className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>{t.navLibrary}</span>}
            </span>
            {savedVideos.length > 0 &&
              (sidebarCollapsed ? (
                <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-[#2563EB]" />
              ) : (
                <span className="rounded-full bg-[#2563EB] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                  {savedVideos.length}
                </span>
              ))}
          </button>
          <button
            type="button"
            onClick={() => {
              setView("history");
              setSidebarOpen(false);
            }}
            title={t.navHistory}
            className={`relative flex w-full items-center rounded-xl py-2.5 text-xs font-semibold transition-colors ${
              sidebarCollapsed ? "justify-center px-0" : "justify-between px-3"
            } ${
              view === "history"
                ? "bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#38BDF8]/15 dark:text-[#38BDF8]"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <History className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>{t.navHistory}</span>}
            </span>
            {searchHistory.length + watchHistory.length > 0 &&
              (sidebarCollapsed ? (
                <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-[#0EA5E9]" />
              ) : (
                <span className="rounded-full bg-[#2563EB] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                  {searchHistory.length + watchHistory.length}
                </span>
              ))}
          </button>
        </nav>

        {/* Historique récent (masqué en mode réduit pour un rendu épuré) */}
        <div className="mt-5 flex-1 overflow-y-auto px-3">
          {!sidebarCollapsed && (
            <>
              <p className="flex items-center gap-1.5 px-2 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <History className="h-3 w-3" /> {t.recentSearchesTitle}
              </p>
              {searchHistory.length === 0 ? (
                <p className="mt-2 px-2 text-[11px] text-slate-400">
                  {t.recentSearchesEmpty}
                </p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {searchHistory.slice(0, 12).map((item) => (
                    <li key={item.query}>
                      <button
                        type="button"
                        onClick={() => runSearch(item.query)}
                        className="w-full truncate rounded-xl px-2.5 py-1.5 text-left text-xs text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white"
                      >
                        {item.query}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        {/* Pont écosystème Olikartor + Thème + Compte Utilisateur (en dessous du mode sombre) */}
        <div
          className={`space-y-2 border-t border-slate-200/70 dark:border-slate-800/80 ${
            sidebarCollapsed ? "p-2.5" : "p-3.5"
          }`}
        >
          {sidebarCollapsed ? (
            <a
              href={olikartorUrl}
              target="_blank"
              rel="noreferrer"
              title={t.olikartorPromoTitle}
              className="flex h-10 w-full items-center justify-center rounded-xl border border-[#2563EB]/25 bg-[#2563EB]/10 text-[#2563EB] transition-colors hover:border-[#2563EB]/60 dark:text-[#38BDF8]"
            >
              <ArrowUpRight className="h-4 w-4" />
            </a>
          ) : (
            <a
              href={olikartorUrl}
              target="_blank"
              rel="noreferrer"
              className="block rounded-2xl border border-[#2563EB]/20 bg-gradient-to-br from-[#2563EB]/10 via-[#0EA5E9]/5 to-transparent p-3 transition-all hover:border-[#2563EB]/50"
            >
              <p className="flex items-center justify-between font-display text-xs font-extrabold text-slate-900 dark:text-white">
                {t.olikartorPromoTitle}
                <ArrowUpRight className="h-3.5 w-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
                {t.olikartorPromoText}
              </p>
            </a>
          )}

          {/* Mode sombre / clair */}
          <button
            type="button"
            onClick={toggleTheme}
            title={dark ? t.lightMode : t.darkMode}
            className={`flex w-full items-center rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 ${
              sidebarCollapsed ? "justify-center px-0" : "justify-between px-3"
            }`}
          >
            {!sidebarCollapsed && <span>{dark ? t.lightMode : t.darkMode}</span>}
            {dark ? (
              <Sun className="h-3.5 w-3.5 text-amber-400" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>

          {/* Compte / Authentification Supabase (directement en dessous du mode sombre) */}
          {authUser ? (
            sidebarCollapsed ? (
              <button
                type="button"
                onClick={handleSignOut}
                title={`${userProfile?.fullName || authUser.email || authT.accountLabel} · ${authT.signOutBtn}`}
                className="flex h-10 w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-extrabold text-[#2563EB] transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-500 dark:border-slate-800 dark:bg-slate-900 dark:text-[#38BDF8]"
              >
                {(userProfile?.fullName || authUser.email || "U").slice(0, 1).toUpperCase()}
              </button>
            ) : (
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-900/70">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] font-display text-xs font-extrabold text-white shadow-sm">
                    {(userProfile?.fullName || authUser.email || "U").slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {userProfile?.fullName || authUser.email?.split("@")[0] || authT.accountLabel}
                      </p>
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                          userProfile?.plan === "pro"
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            : "bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {userProfile?.plan === "pro" && <Crown className="h-2.5 w-2.5" />}
                        {userProfile?.plan === "pro" ? authT.planPro : authT.planFree}
                      </span>
                    </div>
                    <p className="flex items-center gap-1 truncate text-[10px] text-slate-500 dark:text-slate-400">
                      <Cloud className="h-2.5 w-2.5 shrink-0 text-emerald-500" />
                      <span className="truncate">{authUser.email}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    title={authT.signOutBtn}
                    aria-label={authT.signOutBtn}
                    className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-500"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              title={authT.signInBtn}
              className={`flex w-full items-center rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/5 py-2.5 text-sm font-bold text-[#2563EB] transition-colors hover:bg-[#2563EB] hover:text-white dark:border-[#38BDF8]/30 dark:bg-[#38BDF8]/10 dark:text-[#38BDF8] dark:hover:bg-[#38BDF8] dark:hover:text-slate-950 ${
                sidebarCollapsed ? "justify-center px-0" : "justify-between px-3"
              }`}
            >
              {!sidebarCollapsed && <span>{authT.signInBtn}</span>}
              <LogIn className="h-3.5 w-3.5 shrink-0" />
            </button>
          )}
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
            aria-label={t.openMenuLabel}
          >
            <Menu className="h-4 w-4" />
          </button>
          <ViraltorLogo />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-xl border border-slate-200 p-2 text-slate-700 dark:border-slate-800 dark:text-slate-200"
              aria-label={t.themeLabel}
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => (authUser ? setSidebarOpen(true) : setAuthModalOpen(true))}
              className="rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/10 p-2 text-[#2563EB] dark:text-[#38BDF8]"
              aria-label={authUser ? authT.accountLabel : authT.signInBtn}
            >
              {authUser ? (
                <span className="flex h-4 w-4 items-center justify-center font-display text-[11px] font-extrabold">
                  {(userProfile?.fullName || authUser.email || "U").slice(0, 1).toUpperCase()}
                </span>
              ) : (
                <LogIn className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Topbar desktop : compte toujours visible, même sidebar repliée */}
        <header className="sticky top-0 z-30 hidden items-center justify-end gap-2 border-b border-slate-200/70 bg-white/85 px-6 py-2.5 backdrop-blur-md lg:flex dark:border-slate-800/80 dark:bg-[#070B14]/85">
          {authUser ? (
            <span className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-800 dark:text-slate-200">
              <Cloud className="h-3.5 w-3.5 text-emerald-500" />
              {userProfile?.fullName || authUser.email}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-4 py-2 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-95"
            >
              <LogIn className="h-3.5 w-3.5" />
              {authT.signInBtn}
            </button>
          )}
        </header>

        <main
          className={`mx-auto w-full flex-1 px-4 pb-20 pt-8 transition-all duration-200 sm:px-6 lg:px-8 ${
            sidebarCollapsed ? "max-w-6xl" : "max-w-5xl"
          }`}
        >
          {/* === VUE HISTORIQUE (recherches + visionnage, façon YouTube) === */}
          {view === "history" ? (
            <section className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl dark:text-white">
                    {t.historyTitle}
                  </h1>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.historySubtitle}
                  </p>
                </div>
                {(searchHistory.length > 0 || watchHistory.length > 0) && (
                  <button
                    type="button"
                    onClick={clearHistory}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-bold text-red-600 transition-colors hover:bg-red-500/20 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t.historyClearAll}
                  </button>
                )}
              </div>

              <div className="space-y-3">
                <h2 className="flex items-center gap-2 font-display text-base font-extrabold text-slate-900 dark:text-white">
                  <Search className="h-4 w-4 text-[#2563EB]" />
                  {t.historySearchesTitle}
                </h2>
                {searchHistory.length === 0 ? (
                  <div className="glass-card p-8 text-center text-sm text-slate-500">
                    {t.historySearchesEmpty}
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {searchHistory.map((item) => (
                      <li
                        key={item.query}
                        className="glass-card flex items-center gap-3 p-3 transition-all hover:border-[#2563EB]/40"
                      >
                        <button
                          type="button"
                          onClick={() => runSearch(item.query)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="block truncate text-sm font-bold text-slate-900 dark:text-white">
                            {item.query}
                          </span>
                          <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                            {[
                              item.at ? fmtHistoryDate(item.at) : t.historyEarlierLabel,
                              item.resultCount !== null
                                ? `${item.resultCount} ${t.historySolutionsLabel}`
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={t.historyRemove}
                          title={t.historyRemove}
                          onClick={() => {
                            persistSearchHistory(removeSearchHistory(searchHistory, item.query));
                            if (authUser) {
                              const supabase = getSupabaseBrowserClient();
                              if (supabase) void cloudDeleteSearch(supabase, authUser.id, item.query);
                            }
                          }}
                          className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-500"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-3">
                <h2 className="flex items-center gap-2 font-display text-base font-extrabold text-slate-900 dark:text-white">
                  <Play className="h-4 w-4 text-[#0EA5E9]" />
                  {t.historyWatchTitle}
                </h2>
                {watchHistory.length === 0 ? (
                  <div className="glass-card p-8 text-center text-sm text-slate-500">
                    {t.historyWatchEmpty}
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {watchHistory.map((item) => (
                      <li
                        key={item.video.videoId}
                        className="glass-card flex items-center gap-3 p-3 transition-all hover:border-[#2563EB]/40"
                      >
                        <button
                          type="button"
                          onClick={() => openVideo(item.video)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <span className="relative block aspect-video w-24 shrink-0 overflow-hidden rounded-xl bg-slate-200 sm:w-36 dark:bg-slate-800">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.video.thumbnailUrl}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                            {item.video.durationLabel && (
                              <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] font-semibold text-white">
                                {item.video.durationLabel}
                              </span>
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-bold text-slate-900 dark:text-white">
                              {selectedLang === "original"
                                ? item.video.originalTitle
                                : item.video.translatedTitle || item.video.originalTitle}
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {[
                                item.video.channelTitle,
                                item.at ? fmtHistoryDate(item.at) : t.historyEarlierLabel,
                                item.dubLang
                                  ? `${t.historyDubLangLabel} ${item.dubLang.toUpperCase()}`
                                  : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={t.historyRemove}
                          title={t.historyRemove}
                          onClick={() => {
                            persistWatchHistory(
                              removeWatchHistory(watchHistory, item.video.videoId)
                            );
                            if (authUser) {
                              const supabase = getSupabaseBrowserClient();
                              if (supabase) void cloudDeleteWatch(supabase, authUser.id, item.video.videoId);
                            }
                          }}
                          className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-500"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          ) : view === "library" ? (
            <section className="space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl dark:text-white">
                    {t.libraryTitle}
                  </h1>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {t.librarySubtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView("explore")}
                  className="btn-viraltor text-xs"
                >
                  {t.newSearchBtn}
                </button>
              </div>

              {savedVideos.length === 0 ? (
                <div className="glass-card p-10 text-center">
                  <Bookmark className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
                    {t.libraryEmptyTitle}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {t.libraryEmptySub}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {savedVideos.map((video, idx) => (
                    <ResultCard
                      key={video.videoId}
                      video={video}
                      rank={idx + 1}
                      t={t}
                      displayLang={selectedLang}
                      isSaved={true}
                      showOriginal={Boolean(showOriginalMap[video.videoId])}
                      onWatchHere={() => openVideo(video)}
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
                      {t.heroBadge}
                    </span>
                    <h1 className="mt-4 font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
                      {t.heroTitlePre}
                      <span className="bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] bg-clip-text text-transparent">
                        {t.heroTitleHighlight}
                      </span>
                      {t.heroTitlePost}
                    </h1>
                    <p className="mx-auto mt-3 max-w-2xl text-sm text-slate-600 sm:text-base dark:text-slate-400">
                      {t.heroSubtitle}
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
                        placeholder={t.searchPlaceholder}
                        className="w-full rounded-2xl bg-transparent py-3 pl-11 pr-3 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-base dark:text-white"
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
                          {t.searchingBtn}
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" />
                          {t.searchBtn}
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
                      {t.worldwideToggle}
                    </label>

                    <div className="flex items-center gap-2">
                      <Languages className="h-3.5 w-3.5 text-slate-400" />
                      <span className="text-slate-500 dark:text-slate-400">{t.langLabel}</span>
                      <select
                        value={selectedLang}
                        onChange={(e) => handleLanguageChange(e.target.value)}
                        disabled={translating}
                        className="min-h-[44px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-base font-semibold sm:min-h-0 sm:py-1 sm:text-xs text-slate-800 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <option value="original">{t.originalLangOption}</option>
                        {LANG_OPTIONS.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                      {translating && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] dark:text-[#38BDF8]">
                          <Loader2 className="h-3 w-3 animate-spin" /> {t.translatingLabel}
                          {translateProgress && translateProgress.total > 0
                            ? ` ${translateProgress.done}/${translateProgress.total}`
                            : ""}
                        </span>
                      )}
                      {!translating && translateIncomplete > 0 && (
                        <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          {t.translateIncompleteMsg.replace("{n}", String(translateIncomplete))}
                        </span>
                      )}
                    </div>
                  </div>
                </form>

                {/* Explorer par domaines (écran d'accueil SaaS) */}
                {!data && !loading && (
                  <div className="mt-8 text-left">
                    <p className="mb-3 font-mono text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      {t.exploreDomainsLabel}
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
                    {t.loadingTitle}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {t.loadingSub}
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
                          {displayedResults.length} {t.resultsCountLabel} « {data.query} »
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {t.scannedQueriesLabel}{" "}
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
                        <span className="text-slate-500 dark:text-slate-400">{t.sortLabel}</span>
                        <select
                          value={sortMode}
                          onChange={(e) => setSortMode(e.target.value as SortMode)}
                          className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 font-semibold sm:min-h-0 sm:py-1.5 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <option value="score">{t.sortScore}</option>
                          <option value="velocity">{t.sortVelocity}</option>
                          <option value="approval">{t.sortApproval}</option>
                          <option value="comments">{t.sortComments}</option>
                        </select>
                      </div>
                    </div>

                    {/* Critère 4 optionnel post-recherche */}
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3.5 dark:border-slate-800">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-[#2563EB]" />
                        {t.channelAgeLabel}
                      </span>
                      {(
                        [
                          { id: "all", label: t.channelAll },
                          { id: "established", label: t.channelEstablished },
                          { id: "rising", label: t.channelRising },
                          { id: "new", label: t.channelNew },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setChannelAgeFilter(opt.id)}
                          className={`inline-flex min-h-[44px] items-center rounded-full px-3.5 py-2.5 text-xs font-semibold transition-all sm:min-h-0 sm:px-3 sm:py-1 ${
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
                        {t.periodLabel}
                      </span>
                      {(
                        [
                          { id: "all", label: t.periodAll },
                          { id: "2y", label: t.period2y },
                          { id: "90d", label: t.period90d },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setRecencyFilter(opt.id)}
                          className={`inline-flex min-h-[44px] items-center rounded-full px-3.5 py-2.5 text-xs font-semibold transition-all sm:min-h-0 sm:px-3 sm:py-1 ${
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
                            {t.verdictBadge} ({displayedResults[0].scores.total}/100)
                          </span>
                          <p className="mt-1 font-display text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                            {selectedLang !== "original" &&
                            isTitleTranslated(displayedResults[0], selectedLang)
                              ? displayedResults[0].translatedTitle
                              : displayedResults[0].originalTitle}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                            {fmtNum(displayedResults[0].viewsPerDay)} {t.viewsPerDayUnit} · {displayedResults[0].likeRatioPct} % {t.positivePct} · {t.originLabel} {displayedResults[0].originalLang}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openVideo(displayedResults[0])}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-4 py-2.5 text-xs font-bold text-white shadow-md transition-opacity hover:opacity-95"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          {t.verdictWatchBtn}
                        </button>
                      </div>
                    </div>
                  )}

                  {displayedResults.length === 0 ? (
                    <div className="glass-card p-8 text-center text-sm text-slate-500">
                      {t.emptyFilterMsg}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {displayedResults.slice(0, visibleCount).map((video, idx) => (
                        <ResultCard
                          key={video.videoId}
                          video={video}
                          rank={idx + 1}
                          t={t}
                          displayLang={selectedLang}
                          isSaved={isVideoSaved(video.videoId)}
                          showOriginal={
                            selectedLang === "original"
                              ? !showOriginalMap[video.videoId]
                              : Boolean(showOriginalMap[video.videoId])
                          }
                          onWatchHere={() => openVideo(video)}
                          onToggleSave={() => toggleSaveVideo(video)}
                          onToggleOriginal={() =>
                            setShowOriginalMap((prev) => ({
                              ...prev,
                              [video.videoId]: !prev[video.videoId],
                            }))
                          }
                        />
                      ))}
                      {displayedResults.length > visibleCount && (
                        <div className="pt-2 text-center">
                          <button
                            type="button"
                            onClick={() => setVisibleCount((n) => n + 12)}
                            className="inline-flex items-center gap-2 rounded-2xl border border-[#2563EB]/30 bg-white px-5 py-2.5 text-xs font-bold text-[#2563EB] shadow-sm transition-all hover:bg-[#2563EB] hover:text-white dark:border-[#38BDF8]/30 dark:bg-slate-900 dark:text-[#38BDF8] dark:hover:bg-[#38BDF8] dark:hover:text-slate-950"
                          >
                            {t.seeMoreBtn} ({visibleCount} / {displayedResults.length})
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>

      {/* === MODAL AUTHENTIFICATION SUPABASE === */}
      <AuthModal
        open={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthExternalError(null);
        }}
        uiLang={uiLang}
        externalError={authExternalError}
      />

      {/* === LECTEUR INTÉGRÉ VIRALTOR + FICHE IA + AUDIO/DOUBLAGE + TUTEUR Q&A === */}
      {activeVideo && (
        <VideoWorkspaceModal
          video={activeVideo}
          targetLang={selectedLang === "original" ? uiLang : selectedLang}
          uiLang={uiLang}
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
  t,
  displayLang,
  isSaved,
  showOriginal,
  onWatchHere,
  onToggleSave,
  onToggleOriginal,
}: {
  video: ViraltorVideoResult;
  rank: number;
  t: ViraltorDict;
  displayLang: string;
  isSaved: boolean;
  showOriginal: boolean;
  onWatchHere: () => void;
  onToggleSave: () => void;
  onToggleOriginal: () => void;
}) {
  const sentimentMeta =
    video.sentiment === "positive"
      ? {
          label: t.sentimentPositive,
          Icon: CheckCircle2,
          cls: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
        }
      : video.sentiment === "negative"
        ? {
            label: t.sentimentNegative,
            Icon: AlertCircle,
            cls: "bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25",
          }
        : {
            label: t.sentimentMixed,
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
              #{rank} {rank === 1 ? t.bestSolutionBadge : ""}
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
                      {t.precursorBadge}
                    </span>
                  )}
                  {displayLang !== "original" && isTitleTranslated(video, displayLang) && (
                    <button
                      type="button"
                      onClick={onToggleOriginal}
                      className="inline-flex items-center gap-1 rounded-md bg-[#0EA5E9]/12 px-2 py-0.5 text-[10px] font-bold text-[#0EA5E9] hover:bg-[#0EA5E9]/20"
                    >
                      <Languages className="h-3 w-3" />
                      {showOriginal ? t.translatedToggleAi : t.translatedToggleOriginal}
                    </button>
                  )}
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {video.channelTitle}
                    {video.channelCreatedAt && (
                      <span className="ml-1.5 inline-flex items-center gap-1 text-[11px] text-slate-400">
                        · <Calendar className="h-3 w-3" /> {t.channelCreatedPrefix}{" "}
                        {new Date(video.channelCreatedAt).getFullYear()}
                        {video.channelAgeYears !== null ? ` (${video.channelAgeYears} ${t.yearsUnit})` : ""}
                      </span>
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onWatchHere}
                  className="text-left font-display text-base font-extrabold leading-snug text-slate-900 hover:text-[#2563EB] sm:text-lg dark:text-white dark:hover:text-[#38BDF8]"
                >
                  {showOriginal || !isTitleTranslated(video, displayLang)
                    ? video.originalTitle
                    : video.translatedTitle}
                </button>
              </div>

              <div className="shrink-0 rounded-2xl border border-[#2563EB]/25 bg-[#2563EB]/8 px-3 py-1.5 text-center dark:border-[#38BDF8]/30 dark:bg-[#38BDF8]/10">
                <p className="font-mono text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t.scoreAiLabel}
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
                <Flame className="h-3 w-3 text-[#2563EB]" /> {t.velocityLabel}
              </p>
              <p className="mt-0.5 font-mono text-xs font-bold text-slate-900 dark:text-white">
                {fmtNum(video.viewsPerDay)} {t.viewsPerDayUnit}
              </p>
              <p className="text-[10px] text-slate-500">
                {fmtNum(video.viewCount)} {t.viewsUnit} · {fmtAge(video.daysSincePublished, t)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/70">
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <ThumbsUp className="h-3 w-3 text-emerald-500" /> {t.approvalLabel}
              </p>
              <p className="mt-0.5 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                {video.likeRatioPct} % {t.positivePct}
              </p>
              <p className="text-[10px] text-slate-500">
                {fmtNum(video.likeCount)} likes
                {video.dislikeCount !== null ? ` · ${fmtNum(video.dislikeCount)} dislikes` : ""}
              </p>
            </div>

            <div className={`rounded-2xl border px-3 py-2 ${sentimentMeta.cls}`}>
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider">
                <sentimentMeta.Icon className="h-3 w-3" /> {t.sentimentLabel} · {sentimentMeta.label}
              </p>
              <p className="mt-0.5 line-clamp-1 text-[11px] font-semibold">
                {video.sentimentReason}
              </p>
              <p className="text-[10px] opacity-80">
                {fmtNum(video.commentCount)} {t.commentsUnit}
              </p>
            </div>
          </div>

          {/* Actions : Regarder DANS Viraltor + Sauvegarder + Ouvrir sur YouTube */}
          <div className="mt-3.5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={onToggleSave}
              aria-label={isSaved ? t.savedBtn : t.saveBtn}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-3 text-xs font-bold transition-colors sm:min-h-0 sm:py-2 ${
                isSaved
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "border-slate-200 bg-white text-slate-600 hover:border-[#2563EB]/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              {isSaved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
              {isSaved ? t.savedBtn : t.saveBtn}
            </button>
            <a
              href={video.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs font-bold text-slate-700 transition-colors hover:border-[#2563EB]/40 hover:text-[#2563EB] sm:min-h-0 sm:py-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {t.openYoutubeBtn}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              onClick={onWatchHere}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] px-4 py-3 text-xs font-bold text-white shadow-md sm:min-h-0 sm:py-2 transition-opacity hover:opacity-95"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {t.watchGeminiBtn}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
