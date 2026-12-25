import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuthStore } from "../stores/auth";
import { api } from "../lib/api";
import { errorText, tr } from "../i18n";

type Step = "register" | "verify";

function getPasswordStrength(pw: string): { score: number; label: string; color: string } {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  if (score <= 1) return { score: 1, label: tr("Weak"), color: "bg-red-500" };
  if (score === 2) return { score: 2, label: tr("Fair"), color: "bg-orange-500" };
  if (score === 3) return { score: 3, label: tr("Good"), color: "bg-yellow-500" };
  if (score === 4) return { score: 4, label: tr("Strong"), color: "bg-green-500" };
  return { score: 5, label: tr("Very strong"), color: "bg-emerald-400" };
}

function PasswordStrength({ password }: { password: string }) {
  const { score, label, color } = getPasswordStrength(password);
  return (
    <div className="mt-2">
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors ${i <= score ? color : "bg-dark-700"}`}
          />
        ))}
      </div>
      <p className={`mt-1 text-[0.6875rem] ${score <= 2 ? "text-red-400" : "text-slate-500"}`}>{label}</p>
    </div>
  );
}

export default function RegisterPage() {
  const [step, setStep] = useState<Step>("register");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const register = useAuthStore((s) => s.register);
  const verifyEmail = useAuthStore((s) => s.verifyEmail);
  const navigate = useNavigate();

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await register(username, email, password);
      setEmail(res.email);
      setStep("verify");
    } catch (err) {
      setError(errorText(err, tr("Registration failed")));
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await verifyEmail(email, code);
      navigate("/login");
    } catch (err) {
      setError(errorText(err, tr("Verification failed")));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-dark-900">
      <div className="w-full max-w-md rounded-2xl bg-dark-850 p-8 shadow-2xl">
        {/* Header */}
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold text-slate-100">
            <span className="text-nexe-500">Nexe</span>
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            {step === "register"
              ? tr("Create an account to get started.")
              : tr("Check your email for a verification code.")}
          </p>
        </div>

        {/* Error */}
        {error && (
          <div className="mb-4 rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-400 border border-red-500/20">
            {error}
          </div>
        )}

        {step === "register" ? (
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
                minLength={8}
                className="w-full rounded-lg border border-dark-700 bg-dark-900 px-4 py-2.5 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-500 focus:border-nexe-500"
                placeholder={tr("Create a password")}
              />
              {password.length > 0 && <PasswordStrength password={password} />}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-nexe-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-nexe-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? tr("Creating account...") : tr("Register")}
            </button>
          </form>
        ) : (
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
              />
              <p className="mt-2 text-xs text-slate-500">
                {tr("Sent to {email}", { email })}
              </p>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-nexe-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-nexe-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? tr("Verifying...") : tr("Verify Email")}
            </button>

            <button
              type="button"
              disabled={loading || resendCooldown > 0}
              onClick={async () => {
                if (resendCooldown > 0) return;
                try {
                  await api.resendVerification(email);
                  setError("");
                  setResendCooldown(60);
                  const interval = setInterval(() => {
                    setResendCooldown((c) => { if (c <= 1) { clearInterval(interval); return 0; } return c - 1; });
                  }, 1000);
                } catch (err) {
                  setError(errorText(err, tr("Failed to resend")));
                }
              }}
              className="w-full text-center text-sm text-nexe-400 transition-colors hover:text-nexe-300 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {resendCooldown > 0 ? tr("Resend in {n}s", { n: resendCooldown }) : tr("Resend verification code")}
            </button>

            <button
              type="button"
              onClick={() => setStep("register")}
              className="w-full text-center text-sm text-slate-500 transition-colors hover:text-slate-300"
            >
              {tr("Back to registration")}
            </button>
          </form>
        )}

        {/* Login link */}
        <p className="mt-6 text-center text-sm text-slate-400">
          {tr("Already have an account?")}{" "}
          <Link
            to="/login"
            className="font-medium text-nexe-400 transition-colors hover:text-nexe-300"
          >
            {tr("Log In")}
          </Link>
        </p>
      </div>
    </div>
  );
}
