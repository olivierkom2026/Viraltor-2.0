"use client";

import { useEffect, useState } from "react";
import { X, Mail, Lock, User, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/supabase/browser";
import { getAuthDict } from "@/lib/viraltor/auth-i18n";
import { getDict } from "@/lib/viraltor/i18n";
import { ViraltorLogo } from "./ViraltorLogo";

type AuthMode = "signin" | "signup" | "reset";

export function AuthModal({
  open,
  onClose,
  uiLang,
  initialMode = "signin",
  externalError = null,
}: {
  open: boolean;
  onClose: () => void;
  uiLang: string;
  initialMode?: AuthMode;
  externalError?: string | null;
}) {
  const d = getAuthDict(uiLang);
  const configured = isSupabaseConfigured();
  const configError =
    uiLang === "fr"
      ? "Connexion non configurée sur ce déploiement : les variables NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY doivent être définies dans Vercel, puis le site redéployé."
      : uiLang === "es"
        ? "Inicio de sesión no configurado en este despliegue: define NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY en Vercel y vuelve a desplegar."
        : "Sign-in is not configured on this deployment: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel, then redeploy.";
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (externalError) setError(externalError);
  }, [externalError]);
  // Détection en direct côté Supabase (/auth/v1/settings) : dès que Google
  // est activé dans Supabase Dashboard, le bouton s'active instantanément
  // sans redéploiement Vercel.
  const [googleEnabled, setGoogleEnabled] = useState<boolean>(
    process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true"
  );
  const googleDisabledMsg =
    uiLang === "fr"
      ? "La connexion Google n'est pas encore activée dans Supabase (Authentication → Providers → Google). Connecte-toi avec ton e-mail et mot de passe ou active Google dans Supabase."
      : uiLang === "es"
        ? "El inicio de sesión con Google aún no está activado en Supabase (Authentication → Providers → Google). Usa tu correo y contraseña o actívalo en Supabase."
        : "Google sign-in is not enabled yet in Supabase (Authentication → Providers → Google). Sign in with email and password or enable Google in Supabase.";

  useEffect(() => {
    if (!open || !configured) return;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return;
    let cancelled = false;
    fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json?.external) return;
        setGoogleEnabled(Boolean(json.external.google));
      })
      .catch(() => {
        // ignore network hiccup, keep default
      });
    return () => {
      cancelled = true;
    };
  }, [open, configured]);

  // Retour navigateur (bfcache / bouton retour après OAuth) : ne jamais
  // laisser le spinner bloqué avec les boutons désactivés indéfiniment.
  useEffect(() => {
    const reset = () => setLoading(false);
    const onVisible = () => {
      if (document.visibilityState === "visible") reset();
    };
    window.addEventListener("pageshow", reset);
    window.addEventListener("focus", reset);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", reset);
      window.removeEventListener("focus", reset);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError(configError);
      return;
    }

    setLoading(true);
    try {
      if (mode === "signin") {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
        onClose();
      } else if (mode === "signup") {
        const callbackUrl =
          typeof window !== "undefined"
            ? `${window.location.origin}/auth/callback`
            : undefined;
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim() || email.trim().split("@")[0] },
            emailRedirectTo: callbackUrl,
          },
        });
        if (err) throw err;
        if (data.session) {
          onClose();
        } else {
          setSuccess(d.checkEmailSignUp);
        }
      } else {
        const callbackUrl =
          typeof window !== "undefined"
            ? `${window.location.origin}/auth/callback`
            : undefined;
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: callbackUrl,
        });
        if (err) throw err;
        setSuccess(d.checkEmailReset);
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      if (/invalid login credentials/i.test(raw)) {
        setError(
          uiLang === "fr"
            ? "E-mail ou mot de passe incorrect. Si tu n'as pas encore de compte, clique sur « Inscription »."
            : "Invalid email or password. If you don't have an account yet, switch to Sign up."
        );
      } else if (/email not confirmed/i.test(raw)) {
        setError(
          uiLang === "fr"
            ? "Ton adresse e-mail n'est pas encore confirmée. Vérifie ta boîte de réception (ou tes spams) et clique sur le lien de confirmation."
            : "Your email address is not confirmed yet. Check your inbox (or spam) and click the confirmation link."
        );
      } else if (/user already registered/i.test(raw)) {
        setError(
          uiLang === "fr"
            ? "Un compte existe déjà avec cet e-mail. Passe sur l'onglet « Connexion »."
            : "An account already exists with this email. Switch to Sign in."
        );
      } else if (/rate limit|over_email_send_rate_limit/i.test(raw)) {
        setError(
          uiLang === "fr"
            ? "Limite d'envoi d'e-mails atteinte temporairement. Patiente quelques minutes ou désactive la confirmation e-mail dans Supabase."
            : "Email rate limit reached temporarily. Please wait a few minutes."
        );
      } else {
        setError(raw || d.genericError);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError(null);
    if (!googleEnabled) {
      setError(googleDisabledMsg);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError(configError);
      return;
    }
    setLoading(true);
    try {
      const callbackUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}/auth/callback`
          : undefined;
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (err) throw err;
      // Si la redirection n'a pas lieu (provider refusé, retour arrière),
      // débloquer l'interface au lieu d'un spinner éternel.
      window.setTimeout(() => setLoading(false), 8000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : d.genericError;
      setError(
        /unsupported provider|provider is not enabled/i.test(msg)
          ? googleDisabledMsg
          : msg
      );
      setLoading(false);
    }
  }

  const title =
    mode === "signup"
      ? d.modalTitleSignUp
      : mode === "reset"
        ? d.modalTitleReset
        : d.modalTitleSignIn;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#0B1120]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-xl p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          aria-label={getDict(uiLang).closeLabel}
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-5">
          <ViraltorLogo compact />
          <h2 className="mt-3 font-display text-xl font-extrabold text-slate-900 dark:text-white">
            {title}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {d.modalSubtitle}
          </p>
        </div>

        {mode !== "reset" && (
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError(null);
                setSuccess(null);
              }}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${
                mode === "signin"
                  ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
                  : "text-slate-500 hover:text-slate-700 dark:text-slate-400"
              }`}
            >
              {d.tabSignIn}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
                setSuccess(null);
              }}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${
                mode === "signup"
                  ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
                  : "text-slate-500 hover:text-slate-700 dark:text-slate-400"
              }`}
            >
              {d.tabSignUp}
            </button>
          </div>
        )}

        {!configured && (
          <div className="mb-4 flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{configError}</span>
          </div>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="mb-4 flex items-start gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "signup" && (
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {d.fullNameLabel}
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={d.fullNamePlaceholder}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs text-slate-900 outline-none transition-colors focus:border-[#2563EB] focus:bg-white dark:border-slate-700 dark:bg-slate-900/70 dark:text-white dark:focus:border-[#38BDF8]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-300">
              {d.emailLabel}
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={d.emailPlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs text-slate-900 outline-none transition-colors focus:border-[#2563EB] focus:bg-white dark:border-slate-700 dark:bg-slate-900/70 dark:text-white dark:focus:border-[#38BDF8]"
              />
            </div>
          </div>

          {mode !== "reset" && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {d.passwordLabel}
                </label>
                {mode === "signin" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("reset");
                      setError(null);
                      setSuccess(null);
                    }}
                    className="text-[11px] font-semibold text-[#2563EB] hover:underline dark:text-[#38BDF8]"
                  >
                    {d.forgotPasswordLink}
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={d.passwordPlaceholder}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs text-slate-900 outline-none transition-colors focus:border-[#2563EB] focus:bg-white dark:border-slate-700 dark:bg-slate-900/70 dark:text-white dark:focus:border-[#38BDF8]"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !configured}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#2563EB] to-[#0EA5E9] py-2.5 text-xs font-bold text-white shadow-md transition-opacity hover:opacity-95 disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "signup"
              ? d.submitSignUp
              : mode === "reset"
                ? d.submitReset
                : d.submitSignIn}
          </button>
        </form>

        {mode === "reset" ? (
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setError(null);
              setSuccess(null);
            }}
            className="mt-4 w-full text-center text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            {d.backToSignIn}
          </button>
        ) : (
          <>
            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {d.orContinueWith}
              </span>
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>
            <button
              type="button"
              onClick={handleGoogle}
              disabled={loading || !configured || !googleEnabled}
              aria-disabled={!googleEnabled}
              aria-describedby={!googleEnabled ? "google-auth-disabled-note" : undefined}
              title={!googleEnabled ? googleDisabledMsg : undefined}
              className="flex w-full items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white py-2.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              {d.continueWithGoogle}
            </button>
            {!googleEnabled && (
              <p
                id="google-auth-disabled-note"
                role="note"
                className="mt-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-center text-[11px] leading-relaxed text-amber-700 dark:text-amber-400"
              >
                {googleDisabledMsg}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
