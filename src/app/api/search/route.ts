import { NextRequest, NextResponse } from "next/server";
import { runViraltorSearch } from "@/lib/viraltor/engine";
import { getSupabaseClient } from "@/lib/supabase";

export const maxDuration = 60;

/**
 * POST /api/search
 * Body: { query: string, targetLang?: string, worldwide?: boolean }
 *
 * Exécute le moteur Viraltor (multilingue + vélocité + likes/dislikes +
 * sentiment IA des commentaires + date de création de chaîne).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    query?: string;
    targetLang?: string;
    worldwide?: boolean;
  };

  const query = String(body.query ?? "").trim();
  if (query.length < 2) {
    return NextResponse.json(
      { error: "query_too_short", message: "Entre au moins 2 caractères pour lancer la recherche." },
      { status: 400 }
    );
  }

  try {
    const data = await runViraltorSearch({
      query: query.slice(0, 180),
      targetLang: body.targetLang ?? "fr",
      worldwide: body.worldwide !== false,
    });

    // Log asynchrone non bloquant dans Supabase (si migration 001 exécutée)
    const supabase = getSupabaseClient();
    if (supabase) {
      supabase
        .from("viraltor_searches")
        .insert({
          query: data.query,
          target_lang: data.targetLang,
          translated_queries: data.searchedQueries,
          results_count: data.results.length,
          top_video_id: data.results[0]?.videoId ?? null,
          top_score: data.results[0]?.scores.total ?? null,
        })
        .then(() => {}, () => {});
    }

    return NextResponse.json(data);
  } catch (e) {
    console.error("[viraltor/search] error:", e);
    return NextResponse.json(
      {
        error: "search_failed",
        message:
          e instanceof Error
            ? e.message
            : "Erreur lors de l'analyse YouTube. Réessaie dans un instant.",
      },
      { status: 502 }
    );
  }
}
