import React, { useEffect, useState } from "react";
import { ArrowLeft, Lock, Server, AlertCircle, Eye, EyeOff, ArrowRight, FileText } from "lucide-react";
import {
  apiFetch,
  getServerUrl,
  isNativeApp,
  openExternalAuthUrl,
  setAuthToken,
  setServerUrl,
} from "../api";
import ZynxLogo, { ZynxLoader } from "./ZynxLogo";

const FALLBACK_PRIVACY = `Zynx AI (Powered by JANGID CUTS) — Privacy Policy

1. Private Invite-Only Access: Only Gmail accounts explicitly approved by the Admin are permitted to sign in.
2. Strict Data Isolation: Every user's Gemini API key, YouTube/Instagram OAuth tokens, logos, videos, and AI chat history are strictly isolated and encrypted.
3. No Data Sharing: Your social media accounts and API keys are never shared with any other user or third party.
4. Video Storage Retention: Only your latest 5 projects' video files are kept for preview; older media files are automatically deleted.`;

const FALLBACK_TERMS = `Zynx AI (Powered by JANGID CUTS) — Terms & Conditions

1. Authorized Use Only: Access is granted strictly by the Admin and may be revoked at any time.
2. User Responsibility: Users connect their own Gemini API keys and social accounts and are responsible for content published to YouTube and Instagram.
3. Platform Policies: All uploads must comply with YouTube and Instagram community guidelines.`;

export default function LoginScreen({ errorMsg, onClearError, onLoginSuccess, fromSplash, theme = "dark" }) {
  const [mode, setMode] = useState("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);

  const [serverInput, setServerInput] = useState(getServerUrl());
  const [showServerBox, setShowServerBox] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingText, setLoadingText] = useState("Signing in...");
  const [localError, setLocalError] = useState("");
  const [docked, setDocked] = useState(!fromSplash);

  const [legalDocs, setLegalDocs] = useState({
    privacy_policy: FALLBACK_PRIVACY,
    terms_conditions: FALLBACK_TERMS,
  });
  const [legalModal, setLegalModal] = useState(null); // 'privacy' | 'terms' | null

  useEffect(() => {
    if (fromSplash) {
      const t = setTimeout(() => setDocked(true), 50);
      return () => clearTimeout(t);
    }
  }, [fromSplash]);

  useEffect(() => {
    if (getServerUrl()) {
      apiFetch("/api/legal")
        .then((res) => {
          if (res?.privacy_policy || res?.terms_conditions) {
            setLegalDocs({
              privacy_policy: res.privacy_policy || FALLBACK_PRIVACY,
              terms_conditions: res.terms_conditions || FALLBACK_TERMS,
            });
          }
        })
        .catch(() => {});
    }
  }, []);

  const activeError = errorMsg || localError;

  const ensureServerUrl = () => {
    const cleanUrl = serverInput.trim().replace(/\/+$/, "");
    if (!cleanUrl) {
      setShowServerBox(true);
      setLocalError("Please enter your Server URL first.");
      return null;
    }
    setServerUrl(cleanUrl);
    return cleanUrl;
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setLocalError("");
    if (onClearError) onClearError();
    if (!ensureServerUrl()) return;

    setLoadingText(mode === "signup" ? "Creating your account..." : "Signing in...");
    setLoading(true);
    try {
      const endpoint = mode === "signup" ? "/api/auth/register" : "/api/auth/login";
      const payload =
        mode === "signup"
          ? { name: name.trim(), email: email.trim(), password }
          : { email: email.trim(), password };

      const res = await apiFetch(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setAuthToken(res.access_token);
      if (onLoginSuccess) await onLoginSuccess();
    } catch (err) {
      setLocalError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLocalError("");
    if (onClearError) onClearError();
    if (!ensureServerUrl()) return;

    setLoadingText("Opening Google Sign-In...");
    setLoading(true);
    try {
      const redirectMode = isNativeApp() ? "app" : "web";
      const hint = email.trim() ? `&login_hint=${encodeURIComponent(email.trim())}` : "";
      const data = await apiFetch(`/api/auth/google/start?redirect_mode=${redirectMode}${hint}`);
      await openExternalAuthUrl(data.auth_url);
    } catch (err) {
      setLocalError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen app-surface flex flex-col justify-between px-5 md:px-10 py-7 w-full max-w-md md:max-w-4xl lg:max-w-5xl mx-auto relative overflow-hidden">
      {loading && (
        <div className="fixed inset-0 z-50 bg-[#00072D]/80 backdrop-blur-sm flex flex-col items-center justify-center gap-3 text-white">
          <ZynxLoader sizeClass="w-12 h-12" />
          <div className="font-display text-sm font-bold">{loadingText}</div>
          <div className="text-xs opacity-70">Please wait a moment...</div>
        </div>
      )}

      <div
        className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[380px] h-[380px] rounded-full opacity-35 blur-3xl"
        style={{ background: "radial-gradient(circle, #123499 0%, #051650 50%, transparent 75%)" }}
      />

      {/* Responsive Wrapper: Single column on Phone, Split 2-column on Tablet/PC */}
      <div className="relative z-10 my-auto w-full grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-10 items-center">
        {/* Left Hero: Welcome -> Smooth GPU Logo Glide -> Powered by JANGID CUTS */}
        <div className="md:col-span-5 flex flex-col items-center md:items-start text-center md:text-left">
          <div
            className={`transition-all duration-500 ease-out will-change-transform ${
              docked ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-3"
            }`}
          >
            <span className="font-display text-2xl md:text-3xl font-bold tracking-tight">
              {mode === "signup" ? "Welcome To" : "Welcome Back"}
            </span>
          </div>

          <div
            className={`mt-2.5 transition-all duration-500 ease-out will-change-transform ${
              docked ? "scale-100 translate-y-0 opacity-100" : "scale-110 translate-y-4 opacity-90"
            }`}
          >
            <ZynxLogo variant="full" theme={theme} className="h-10 md:h-12" />
          </div>

          <div
            className={`mt-2 font-display text-[10px] md:text-xs font-semibold uppercase tracking-[0.22em] opacity-75 transition-all duration-500 delay-100 ${
              docked ? "opacity-80 translate-y-0" : "opacity-0 translate-y-2"
            }`}
          >
            Powered by JANGID CUTS
          </div>

          <div className="hidden md:block mt-6 p-4 rounded-2xl card-gradient space-y-2 text-xs opacity-85 max-w-sm">
            <div className="font-display font-bold text-sm">Private AI Viral Clipper</div>
            <p className="opacity-80 leading-relaxed">
              Turn 3-5+ hour YouTube videos &amp; livestreams into 9:16 vertical Reels &amp; Shorts with AI captions, custom logo, and 1-click publishing.
            </p>
          </div>
        </div>

        {/* Right Auth Card */}
        <div
          className={`md:col-span-7 w-full space-y-3.5 transition-all duration-500 delay-100 ${
            docked ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 pointer-events-none"
          }`}
        >
        {activeError && (
          <div className="p-3.5 rounded-2xl card-gradient border border-red-400/50 text-xs flex gap-2.5 items-start">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
            <div className="leading-relaxed">
              <div className="font-bold mb-0.5">Access Not Allowed</div>
              <div>{activeError}</div>
            </div>
          </div>
        )}

        <form onSubmit={handleFormSubmit} className="p-5 rounded-3xl card-gradient shadow-2xl space-y-3.5">
          {mode === "signup" && (
            <div className="space-y-1">
              <label className="text-[11px] font-medium opacity-75">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full input-surface rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-[11px] font-medium opacity-75">Email Address (Gmail)</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com"
              className="w-full input-surface rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium opacity-75">Password</label>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "signup" ? "Min 6 characters" : "Enter password"}
                className="w-full input-surface rounded-xl pl-3.5 pr-10 py-2.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 opacity-70 hover:opacity-100"
                aria-label="Toggle password visibility"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-2xl btn-primary-gradient font-display font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-[0.99] transition disabled:opacity-60"
          >
            {loading ? "Please wait..." : mode === "signup" ? "Create Account" : "Sign In"}
            <ArrowRight className="w-4 h-4" />
          </button>

          {/* Plain non-linked prefix text + ONLY Create new account / Sign In clickable */}
          <div className="text-center pt-1 text-xs">
            {mode === "signin" ? (
              <>
                <span className="opacity-75">Don&apos;t have a account? </span>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setLocalError("");
                  }}
                  className="font-semibold underline underline-offset-4 hover:opacity-85"
                >
                  Create new account
                </button>
              </>
            ) : (
              <>
                <span className="opacity-75">Already have an account? </span>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setLocalError("");
                  }}
                  className="font-semibold underline underline-offset-4 hover:opacity-85"
                >
                  Sign In
                </button>
              </>
            )}
          </div>
        </form>

        <div className="flex items-center gap-3 px-2">
          <div className="h-px flex-1 bg-[var(--border-subtle)]" />
          <span className="text-[11px] font-semibold tracking-widest opacity-55">OR</span>
          <div className="h-px flex-1 bg-[var(--border-subtle)]" />
        </div>

        {/* Continue with Google + Official Colored Google G Logo */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="w-full py-3.5 px-5 rounded-2xl btn-contrast-gradient font-display font-bold text-sm flex items-center justify-center gap-3 shadow-xl active:scale-[0.99] transition disabled:opacity-60"
        >
          <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          <span>Continue with Google</span>
        </button>
        <p className="text-[11px] text-center opacity-70 px-2">
          Tip: If you have many Gmail accounts on this device, enter your Gmail above first, then tap &ldquo;Continue with Google&rdquo;.
        </p>

        {showServerBox && (
          <div className="p-3.5 rounded-2xl card-gradient space-y-2 animate-fade-up">
            <label className="text-[11px] font-medium opacity-75 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5" /> Server URL
            </label>
            <input
              type="url"
              value={serverInput}
              onChange={(e) => setServerInput(e.target.value)}
              placeholder="https://your-space.hf.space"
              className="w-full input-surface rounded-xl px-3 py-2 text-xs"
            />
          </div>
        )}
        </div>
      </div>

      {/* Footer: Privacy Policy, Terms & Conditions + Server URL */}
      <div
        className={`relative z-10 space-y-2 pt-2 transition-opacity duration-500 ${
          docked ? "opacity-100" : "opacity-0"
        }`}
      >
        <div className="flex items-center justify-center gap-3 text-[11px] opacity-75">
          <button
            type="button"
            onClick={() => setLegalModal("privacy")}
            className="underline underline-offset-2 hover:opacity-100"
          >
            Privacy Policy
          </button>
          <span>•</span>
          <button
            type="button"
            onClick={() => setLegalModal("terms")}
            className="underline underline-offset-2 hover:opacity-100"
          >
            Terms &amp; Conditions
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px] opacity-60">
          <span className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" /> Invite-only private access
          </span>
          <button
            type="button"
            onClick={() => setShowServerBox((v) => !v)}
            className="underline underline-offset-2"
          >
            {showServerBox ? "Hide Server" : "Server URL"}
          </button>
        </div>
      </div>

      {/* Privacy Policy / Terms Full-Screen Overlay with BIG Top-Left BACK Button */}
      {legalModal && (
        <div className="fixed inset-0 z-50 app-surface flex flex-col max-w-md md:max-w-2xl mx-auto animate-fade-up">
          <div className="nav-gradient border-b px-4 py-3 flex items-center gap-3">
            <button
              onClick={() => setLegalModal(null)}
              className="px-3.5 py-2 rounded-2xl btn-secondary-gradient flex items-center gap-1.5 text-xs font-display font-bold tracking-wide"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>BACK</span>
            </button>
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <FileText className="w-4 h-4" />
              {legalModal === "privacy" ? "Privacy Policy" : "Terms & Conditions"}
            </h3>
          </div>
          <div className="flex-1 overflow-y-auto p-5">
            <div className="text-xs opacity-90 whitespace-pre-wrap leading-relaxed p-4 rounded-3xl card-gradient">
              {legalModal === "privacy" ? legalDocs.privacy_policy : legalDocs.terms_conditions}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
