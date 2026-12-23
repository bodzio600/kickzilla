import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "./api";
import { Notice } from "./components";
import "./google-sign-in.css";

type GoogleConfig = { enabled:boolean; origin?:string; linked?:boolean; password?:boolean };

export function useGoogleConfig(link = false) {
  const [config, setConfig] = useState<GoogleConfig>();
  useEffect(() => {
    api<GoogleConfig>("/auth/google/" + (link ? "account" : "config")).then(setConfig).catch(() => {});
  }, [link]);
  return config;
}

export function GoogleSignIn({ next, config }: { next?: string; config?:GoogleConfig }) {
  const link = next === undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reason = new URLSearchParams(useLocation().search).get("google");

  async function start() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{url:string}>("/auth/google/start","POST",{next,link});
      window.location.assign(result.url);
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  }

  if (config?.linked) return <div className="google-linked">
    <strong>Google connected</strong>
  </div>;
  const enabled = config?.enabled && config.origin === window.location.origin;
  if (!enabled && !reason) return null;
  const message = reason === "existing" ? "Sign in with your password first, then connect Google in Settings."
    : reason === "mismatch" ? "Choose the Google account that matches your profile email."
    : reason === "cancelled" ? "Google sign-in cancelled."
    : reason ? "Google sign-in failed. Please try again." : "";
  return <div className={link ? "google-connect" : "google-login"}>
    {(error || message) && <Notice error={!!error || reason !== "cancelled"}>{error || message}</Notice>}
    {enabled && <>
      <button type="button" className="google-button" disabled={busy} onClick={start}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"/>
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.05-3.72 1.05-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"/>
          <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88Z"/>
          <path fill="#EA4335" d="M12 5.37c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.82 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z"/>
        </svg>
        {busy ? "Opening Google…" : link ? "Connect Google" : "Continue with Google"}
      </button>
      {!link && <div className="google-divider">or continue with email</div>}
    </>}
  </div>;
}
