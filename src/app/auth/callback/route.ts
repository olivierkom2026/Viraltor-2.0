import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Callback OAuth / Email (Supabase Auth PKCE) — échange le `code` contre une session.
 */
export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const origin = requestUrl.origin;
  const code = requestUrl.searchParams.get("code");

  const nextParam = requestUrl.searchParams.get("next") ?? "/";
  const target =
    nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";

  const toHomeError = (kind: string, msg?: string) => {
    const params = new URLSearchParams({ auth_error: kind });
    if (msg) params.set("msg", msg.slice(0, 200));
    return NextResponse.redirect(`${origin}/?${params.toString()}`);
  };

  const oauthError =
    requestUrl.searchParams.get("error_description") ??
    requestUrl.searchParams.get("error");
  if (oauthError) {
    console.error("[viraltor/auth/callback] OAuth error:", oauthError);
    return toHomeError("oauth", oauthError);
  }

  if (!code) {
    return NextResponse.redirect(`${origin}${target}`);
  }

  const supabase = createSupabaseServerClient();
  if (!supabase) {
    return toHomeError("config", "Supabase non configuré sur ce déploiement.");
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.error("[viraltor/auth/callback] exchangeCodeForSession:", error.message);
    return toHomeError("exchange", error.message);
  }

  return NextResponse.redirect(`${origin}${target}`);
}
