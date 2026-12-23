import { GoogleSignIn, useGoogleConfig } from "./GoogleSignIn";
import { FormEvent, ReactNode, useState } from "react";
import { Link, Location, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, Eye, MailCheck, ShieldCheck } from "lucide-react";
import { api, User } from "./api";
import { Brand, Notice } from "./components";

const nextKey = "kz_next";
// Where to go after signing in: the page that asked for it, the chosen plan or the chosen channel.
export function destination({ search, state }: Location) {
  const params = new URLSearchParams(search);
  if (params.has("google")) {
    params.delete("google");
    search = params.size ? "?" + params.toString() : "";
  }
  if (state?.from) return state.from as string;
  return (new URLSearchParams(search).has("plan") ? "/dashboard/billing" : "/dashboard") + search;
}

function AuthPage({ eyebrow, title, text, children }: {
  eyebrow: string;
  title: string;
  text: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="auth-page">
      <div className="auth-art">
        <Brand />
        <div className="auth-story">
          <span className="eyebrow">THE CITY IS WAITING</span>
          <h1>
            Your stream.
            <br />
            Your crowd.
            <br />
            <em>Your monster.</em>
          </h1>
          <p>A control room for your next chapter.</p>
          <div className="auth-trust">
            <ShieldCheck size={18} /> No Kick password. No stream key.
          </div>
        </div>
        <p className="auth-art-foot">kickZILLA / ATOMIC VIEWERS</p>
      </div>
      <div className="auth-side">
        <Link to="/" className="back-link">
          <ArrowLeft size={16} /> Back to the city
        </Link>
        <div className="auth-form">
          <img src="/assets/avatars/rex.png" className="auth-avatar" alt="Green kaiju mascot" />
          <span className="eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
          <p>{text}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

function useSubmit(action: () => Promise<unknown>) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { error, busy, run };
}

function EmailField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label>
      Email address
      <input type="email" name="email" placeholder="you@example.com" autoComplete="email" autoCapitalize="none"
        required maxLength={254} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
function NewPasswordField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label>
      {label}
      <input type="password" name="password" placeholder="At least 12 characters" autoComplete="new-password"
        minLength={12} maxLength={128} required value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button className="button primary full" disabled={busy}>
      {busy ? "Please wait…" : children}
      <ArrowUpRight size={18} />
    </button>
  );
}

export function Auth({ mode, onLogin }: { mode: "login" | "register"; onLogin: (u: User) => void }) {
  const location = useLocation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(0);
  const google = useGoogleConfig();
  const register = mode === "register";
  const { error, busy, run } = useSubmit(async () => {
    const result = await api<User | { confirmEmail: true }>("/auth/" + mode, "POST", {
      email,
      password,
      ...(register ? { displayName: name } : {}),
    });
    // App redirects as soon as the user is known.
    if (!("confirmEmail" in result)) return onLogin(result);
    // The emailed link opens a new tab, so remember where this visitor was heading.
    localStorage.setItem(nextKey, destination(location));
    setSent((n) => n + 1);
  });

  if (sent)
    return (
      <AuthPage eyebrow="ONE MORE STEP" title="Check your inbox."
        text={<>We sent a link to <b>{email}</b>. Open it to finish creating your account.</>}>
        {error ? <Notice error>{error}</Notice> : sent > 1 && <Notice>Request sent again. Use the newest email.</Notice>}
        <button className="button secondary full" disabled={busy} onClick={() => run()}>
          <MailCheck size={18} /> {busy ? "Sending…" : "Send again"}
        </button>
        <p className="fine-print">Nothing there? Check spam. You can get up to 5 emails an hour.</p>
        <p className="auth-switch">
          Wrong address?
          <button className="inline-link" onClick={() => setSent(0)}>Change it</button>
        </p>
      </AuthPage>
    );
  return (
    <AuthPage
      eyebrow={register ? "A NEW MONSTER AWAKENS" : "WELCOME BACK, MONSTER"}
      title={register ? "Hatch your account." : "Back to the controls."}
      text={register ? "Your free viewer trial is a few clicks away." : "Sign in to your kickZILLA control room."}
    >
      <GoogleSignIn config={google} next={destination(location)} />
      <form className="form-stack" onSubmit={run}>
        {register ? (
          <>
            <label>
              Your name
              <input name="name" placeholder="How should we call you?" autoComplete="name" minLength={2} maxLength={40}
                required value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <EmailField value={email} onChange={setEmail} />
            <NewPasswordField label="Password" value={password} onChange={setPassword} />
          </>
        ) : (
          <>
            <label>
              Email or username
              <input name="email" placeholder="you@example.com" autoComplete="username" autoCapitalize="none"
                required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              Password
              <input type="password" name="password" placeholder="Enter your password" autoComplete="current-password"
                maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <Link className="auth-forgot" to="/forgot-password">Forgot password?</Link>
          </>
        )}
        {error && <Notice error>{error}</Notice>}
        <Submit busy={busy}>{register ? "Create account" : "Sign in"}</Submit>
      </form>
      {register && (
        <p className="fine-print">
          By creating an account, you agree to our <Link to="/terms">terms & privacy notice</Link>.
        </p>
      )}
      <p className="auth-switch">
        {register ? "Already hatched?" : "New to the city?"}{" "}
        <Link to={(register ? "/login" : "/register") + location.search} state={location.state}>
          {register ? "Sign in" : "Create an account"} →
        </Link>
      </p>
      <div className="auth-module-note">
        <Eye size={16} /> Viewer trial available · Chat & follow bots unavailable
      </div>
    </AuthPage>
  );
}

export function VerifyEmail({ onLogin }: { onLogin: (u: User) => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  // A click rather than an automatic request, so mail scanners cannot use up the link.
  const { error, busy, run } = useSubmit(async () => {
    onLogin(await api<User>("/auth/verify", "POST", { token: location.hash.slice(1) }));
    const next = localStorage.getItem(nextKey) || "/dashboard";
    localStorage.removeItem(nextKey);
    navigate(next, { replace: true });
  });
  return (
    <AuthPage eyebrow="ALMOST THERE" title="Confirm your email." text="One click and your control room is ready.">
      <form className="form-stack" onSubmit={run}>
        {error && <Notice error>{error}</Notice>}
        <Submit busy={busy}>Confirm and continue</Submit>
      </form>
      <p className="auth-switch"><Link to="/login">Go to sign in →</Link></p>
    </AuthPage>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const { error, busy, run } = useSubmit(async () => {
    await api("/auth/forgot", "POST", { email });
    setSent(true);
  });
  return (
    <AuthPage eyebrow="ACCOUNT RECOVERY" title={sent ? "Check your inbox." : "Forgot your password?"}
      text={sent
        ? <>If <b>{email}</b> has an account, a reset link is on its way. It expires in 1 hour.</>
        : "Enter your account email and we will send you a reset link."}>
      {!sent && (
        <form className="form-stack" onSubmit={run}>
          <EmailField value={email} onChange={setEmail} />
          {error && <Notice error>{error}</Notice>}
          <Submit busy={busy}>Send reset link</Submit>
        </form>
      )}
      <p className="auth-switch"><Link to="/login">Back to sign in →</Link></p>
    </AuthPage>
  );
}

export function ResetPassword({ onLogin }: { onLogin: (u: User) => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const { error, busy, run } = useSubmit(async () => {
    onLogin(await api<User>("/auth/reset", "POST", { token: location.hash.slice(1), password }));
    navigate("/dashboard", { replace: true });
  });
  return (
    <AuthPage eyebrow="ACCOUNT RECOVERY" title="Choose a new password." text="Every other session will be signed out.">
      <form className="form-stack" onSubmit={run}>
        <NewPasswordField label="New password" value={password} onChange={setPassword} />
        {error && <Notice error>{error}</Notice>}
        <Submit busy={busy}>Save and sign in</Submit>
      </form>
      <p className="auth-switch"><Link to="/forgot-password">Request a new link →</Link></p>
    </AuthPage>
  );
}
