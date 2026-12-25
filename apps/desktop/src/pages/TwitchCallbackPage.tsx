import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuthStore } from "../stores/auth";
import { errorText, tr } from "../i18n";

type Step = "loading" | "register" | "verify" | "error";

export default function TwitchCallbackPage() {
  const [step, setStep] = useState<Step>("loading");
  const [error, setError] = useState("");
  const navigate = useNavigate();

  // Pre-filled from Twitch for new users
  const params = new URLSearchParams(window.location.search);
  const isNew = params.get("isNew") === "true";
  const twitchId = params.get("twitchId") || "";
  const twitchLogin = params.get("twitchLogin") || "";
  const twitchDisplayName = params.get("twitchDisplayName") || "";
  const twitchEmail = params.get("twitchEmail") || "";
  const twitchAvatar = params.get("twitchAvatar") || "";

  // Registration form state
  const [username, setUsername] = useState(twitchLogin);
  const [email, setEmail] = useState(twitchEmail);
  const [password, setPassword] = useState("");
  const [regLoading, setRegLoading] = useState(false);
  const [code, setCode] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  // Handle existing user login or link completion
  useEffect(() => {
    // Handle link completion (user connected Twitch from Settings)
    const linked = params.get("linked");
    if (linked === "true") {
      // Update auth store with fresh user data (includes twitchId now)
      api.getMe().then((user) => {
        localStorage.setItem("user", JSON.stringify(user));
        useAuthStore.setState({ user });
        navigate("/", { replace: true });
      }).catch(() => {
        navigate("/", { replace: true });
      });
      return;
    }

    // Handle error from callback
    const errorMsg = params.get("error");
    if (errorMsg) {
      setError(errorMsg);
      setStep("error");
      return;
    }

    if (isNew) {
      setStep("register");
      return;
    }

    const accessToken = params.get("accessToken");
    const refreshToken = params.get("refreshToken");

    if (!accessToken) {
      setError(tr("No access token received from Twitch login."));
      setStep("error");
      return;
    }

    // Set tokens and fetch user
    api.setToken(accessToken);
    if (refreshToken) api.setRefreshToken(refreshToken);
    localStorage.setItem("token", accessToken);
    if (refreshToken) localStorage.setItem("refreshToken", refreshToken);

    api
      .getMe()
      .then((user) => {
        localStorage.setItem("user", JSON.stringify(user));
        useAuthStore.setState({
          user,
          token: accessToken,
          refreshToken,
          isAuthenticated: true,
          authLoading: false,
        });
        navigate("/", { replace: true });
      })
      .catch((err) => {
        setError(errorText(err, tr("Failed to fetch user info. Please try again.")));
        setStep("error");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError("");
    setRegLoading(true);
    try {
      await api.registerWithTwitch(
        username.trim(),
        email.trim(),
        password,
        twitchId,
        twitchLogin,
        twitchDisplayName,
        twitchEmail,
        twitchAvatar,
      );
      setStep("verify");
    } catch (err) {
      setError(errorText(err, tr("Registration failed")));
    } finally {
      setRegLoading(false);
    }
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    setError("");
    setRegLoading(true);
    try {
      const { verifyEmail } = useAuthStore.getState();
      await verifyEmail(email.trim(), code);
      // Auto-login after verification
      const { login } = useAuthStore.getState();
      await login(email.trim(), password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(errorText(err, tr("Verification failed")));
    } finally {
      setRegLoading(false);
    }
  }

  async function handleResend() {
    if (resendCooldown > 0) return;
    setError("");
    try {
      await api.resendVerification(email.trim());
      setResendCooldown(60);
      const interval = setInterval(() => {
        setResendCooldown((c) => { if (c <= 1) { clearInterval(interval); return 0; } return c - 1; });
      }, 1000);
    } catch (err) {
      setError(errorText(err, tr("Failed to resend")));
    }
  }

  // Loading state
  if (step === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dark-900">
        <div className="flex flex-col items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-[#9146FF] text-xl font-bold text-white">
            <svg viewBox="0 0 24 24" className="h-7 w-7 fill-current">
              <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z" />
            </svg>
          </div>
          <p className="text-sm text-slate-400">{tr("Logging in with Twitch...")}</p>
          <div className="h-1 w-32 overflow-hidden rounded-full bg-dark-800">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-[#9146FF]" />
          </div>
        </div>
      </div>
    );
  }

  // Error state
  if (step === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dark-900">
        <div className="w-full max-w-md rounded-2xl bg-dark-850 p-8 shadow-2xl">
          <div className="mb-6 text-center">
            <h1 className="text-2xl font-bold text-slate-100">{tr("Login Failed")}</h1>
          </div>
          <div className="mb-6 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
          <button
            onClick={() => navigate("/login", { replace: true })}
            className="w-full rounded-lg bg-nexe-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-nexe-600"
          >
            {tr("Back to Login")}
          </button>
        </div>
      </div>
    );
  }

  // Verify email step
  if (step === "verify") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dark-900">
        <div className="w-full max-w-md rounded-2xl bg-dark-850 p-8 shadow-2xl">
          <div className="mb-6 text-center">
            <h1 className="text-2xl font-bold text-slate-100">{tr("Verify your email")}</h1>
            <p className="mt-2 text-sm text-slate-400">
              {tr("We sent a verification code to")} <span className="text-slate-200">{email}</span>
            </p>
          </div>

          {error && (
            <div className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
              {error}
            </div>
          )}

          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
                {tr("Verification Code")}
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                maxLength={6}
                className="w-full rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-center text-lg tracking-[0.5em] text-slate-200 outline-none transition-colors placeholder:text-slate-500 placeholder:tracking-normal focus:border-nexe-500"
                placeholder={tr("Enter code")}
                autoFocus
              />
            </div>

            <button
              type="submit"
              disabled={regLoading || !code}
              className="w-full rounded-lg bg-nexe-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-nexe-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {regLoading ? tr("Verifying...") : tr("Verify & Continue")}
            </button>

            <button
              type="button"
              onClick={handleResend}
              disabled={resendCooldown > 0}
              className="w-full text-center text-sm text-nexe-400 transition-colors hover:text-nexe-300 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {resendCooldown > 0 ? tr("Resend in {n}s", { n: resendCooldown }) : tr("Resend verification code")}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // New user registration form
  return (
    <div className="flex min-h-screen items-center justify-center bg-dark-900">
      <div className="w-full max-w-md rounded-2xl bg-dark-850 p-8 shadow-2xl">
        {/* Header */}
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-slate-100">
            {tr("Welcome to")}{" "}<span className="text-nexe-500">Nexe</span>
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            {tr("Complete your account to continue with Twitch.")}
          </p>
        </div>

        {/* Twitch info */}
        <div className="mb-6 flex items-center gap-3 rounded-lg border border-[#9146FF]/20 bg-[#9146FF]/10 px-4 py-3">
          <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 fill-[#9146FF]">
            <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0 1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714z" />
          </svg>
          <div>
            <p className="text-sm font-medium text-white">
              {twitchDisplayName || twitchLogin}
            </p>
            <p className="text-xs text-slate-400">{tr("Twitch account will be linked")}</p>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="mb-4 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
              {tr("Username")}
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              className="w-full rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-500 focus:border-nexe-500"
              placeholder={tr("Choose a username")}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
              {tr("Email")}
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-500 focus:border-nexe-500"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-300">
              {tr("Password")}
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-500 focus:border-nexe-500"
              placeholder={tr("Create a password")}
            />
          </div>

          <button
            type="submit"
            disabled={regLoading}
            className="w-full rounded-lg bg-nexe-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-nexe-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {regLoading ? tr("Creating account...") : tr("Create Account")}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-400">
          {tr("Already have an account?")}{" "}
          <a
            href="/login"
            className="font-medium text-nexe-400 transition-colors hover:text-nexe-300"
          >
            {tr("Log In")}
          </a>
        </p>
      </div>
    </div>
  );
}
