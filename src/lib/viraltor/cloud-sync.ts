import type { SupabaseClient } from "@supabase/supabase-js";
import type { ViraltorVideoResult } from "./types";
import type { SearchHistoryEntry, WatchHistoryEntry } from "./history";

export type ViraltorUserProfile = {
  id: string;
  email: string | null;
  fullName: string | null;
  avatarUrl: string | null;
  preferredLang: string;
  plan: "free" | "pro";
};

export type CloudState = {
  profile: ViraltorUserProfile | null;
  saved: ViraltorVideoResult[];
  searchHistory: SearchHistoryEntry[];
  watchHistory: WatchHistoryEntry[];
};

export async function fetchCloudState(
  supabase: SupabaseClient,
  userId: string
): Promise<CloudState> {
  const [profRes, savedRes, searchRes, watchRes] = await Promise.all([
    supabase
      .from("viraltor_profiles")
      .select("id, email, full_name, avatar_url, preferred_lang, plan")
      .eq("id", userId)
      .maybeSingle(),
    supabase
      .from("viraltor_saved")
      .select("video_data, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("viraltor_search_history")
      .select("query, result_count, searched_at")
      .eq("user_id", userId)
      .order("searched_at", { ascending: false })
      .limit(40),
    supabase
      .from("viraltor_watch_history")
      .select("video_data, dub_lang, query, watched_at")
      .eq("user_id", userId)
      .order("watched_at", { ascending: false })
      .limit(40),
  ]);

  const profile: ViraltorUserProfile | null = profRes.data
    ? {
        id: profRes.data.id,
        email: profRes.data.email ?? null,
        fullName: profRes.data.full_name ?? null,
        avatarUrl: profRes.data.avatar_url ?? null,
        preferredLang: profRes.data.preferred_lang || "original",
        plan: profRes.data.plan === "pro" ? "pro" : "free",
      }
    : null;

  const saved: ViraltorVideoResult[] = (savedRes.data || [])
    .map((r) => r.video_data as ViraltorVideoResult)
    .filter((v) => v && typeof v.videoId === "string");

  const searchHistory: SearchHistoryEntry[] = (searchRes.data || [])
    .map((r) => ({
      query: String(r.query || ""),
      at: r.searched_at ? new Date(r.searched_at).getTime() : Date.now(),
      resultCount: typeof r.result_count === "number" ? r.result_count : null,
    }))
    .filter((e) => e.query.length > 0);

  const watchHistory: WatchHistoryEntry[] = (watchRes.data || [])
    .map((r) => ({
      video: r.video_data as ViraltorVideoResult,
      at: r.watched_at ? new Date(r.watched_at).getTime() : Date.now(),
      dubLang: r.dub_lang ?? undefined,
      query: r.query ?? undefined,
    }))
    .filter((e) => e.video && typeof e.video.videoId === "string");

  return { profile, saved, searchHistory, watchHistory };
}

export async function mergeLocalToCloud(
  supabase: SupabaseClient,
  userId: string,
  localSaved: ViraltorVideoResult[],
  localSearches: SearchHistoryEntry[],
  localWatches: WatchHistoryEntry[]
): Promise<void> {
  const ops: PromiseLike<unknown>[] = [];

  if (localSaved.length > 0) {
    ops.push(
      supabase.from("viraltor_saved").upsert(
        localSaved.slice(0, 50).map((v) => ({
          user_id: userId,
          video_id: v.videoId,
          video_data: v,
        })),
        { onConflict: "user_id,video_id", ignoreDuplicates: true }
      )
    );
  }

  if (localSearches.length > 0) {
    ops.push(
      supabase.from("viraltor_search_history").upsert(
        localSearches.slice(0, 30).map((s) => ({
          user_id: userId,
          query: s.query,
          result_count: s.resultCount,
          searched_at: new Date(s.at || Date.now()).toISOString(),
        })),
        { onConflict: "user_id,query", ignoreDuplicates: true }
      )
    );
  }

  if (localWatches.length > 0) {
    ops.push(
      supabase.from("viraltor_watch_history").upsert(
        localWatches.slice(0, 30).map((w) => ({
          user_id: userId,
          video_id: w.video.videoId,
          video_data: w.video,
          dub_lang: w.dubLang ?? null,
          query: w.query ?? null,
          watched_at: new Date(w.at || Date.now()).toISOString(),
        })),
        { onConflict: "user_id,video_id", ignoreDuplicates: true }
      )
    );
  }

  await Promise.allSettled(ops);
}

export async function cloudUpsertSaved(
  supabase: SupabaseClient,
  userId: string,
  video: ViraltorVideoResult
): Promise<void> {
  await supabase.from("viraltor_saved").upsert(
    { user_id: userId, video_id: video.videoId, video_data: video },
    { onConflict: "user_id,video_id" }
  );
}

export async function cloudDeleteSaved(
  supabase: SupabaseClient,
  userId: string,
  videoId: string
): Promise<void> {
  await supabase
    .from("viraltor_saved")
    .delete()
    .eq("user_id", userId)
    .eq("video_id", videoId);
}

export async function cloudUpsertSearch(
  supabase: SupabaseClient,
  userId: string,
  query: string,
  resultCount: number | null
): Promise<void> {
  await supabase.from("viraltor_search_history").upsert(
    {
      user_id: userId,
      query,
      result_count: resultCount,
      searched_at: new Date().toISOString(),
    },
    { onConflict: "user_id,query" }
  );
}

export async function cloudDeleteSearch(
  supabase: SupabaseClient,
  userId: string,
  query: string
): Promise<void> {
  await supabase
    .from("viraltor_search_history")
    .delete()
    .eq("user_id", userId)
    .eq("query", query);
}

export async function cloudUpsertWatch(
  supabase: SupabaseClient,
  userId: string,
  entry: WatchHistoryEntry
): Promise<void> {
  await supabase.from("viraltor_watch_history").upsert(
    {
      user_id: userId,
      video_id: entry.video.videoId,
      video_data: entry.video,
      dub_lang: entry.dubLang ?? null,
      query: entry.query ?? null,
      watched_at: new Date(entry.at || Date.now()).toISOString(),
    },
    { onConflict: "user_id,video_id" }
  );
}

export async function cloudDeleteWatch(
  supabase: SupabaseClient,
  userId: string,
  videoId: string
): Promise<void> {
  await supabase
    .from("viraltor_watch_history")
    .delete()
    .eq("user_id", userId)
    .eq("video_id", videoId);
}

export async function cloudClearAllHistory(
  supabase: SupabaseClient,
  userId: string
): Promise<void> {
  await Promise.allSettled([
    supabase.from("viraltor_search_history").delete().eq("user_id", userId),
    supabase.from("viraltor_watch_history").delete().eq("user_id", userId),
  ]);
}
