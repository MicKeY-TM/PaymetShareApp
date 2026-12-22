import {
  CheckCircle2,
  Chrome,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { SUPPORTED_LANGUAGES, t, type Language } from '../../i18n/translations';
import { apiFetch, setStoredTokens } from '../../lib/api';
import { SUPPORTED_CURRENCIES } from '../../lib/currencies';

export interface UserProfile {
  id: string;
  email: string | null;
  mobileNumber: string | null;
  fullName: string;
  platformRole: string;
  preferredLanguage: string;
  defaultCurrency: string;
}

interface AuthResponse {
  user: UserProfile;
  accessToken: string;
  refreshToken: string;
  devOtp?: string;
}

interface AuthViewProps {
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  onAuthenticated: (user: UserProfile) => void;
  canInstall?: boolean;
  onInstallApp?: () => void;
}

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$/;

export function AuthView({
  language,
  onChangeLanguage,
  onAuthenticated,
  canInstall,
  onInstallApp,
}: AuthViewProps) {
  const [mode, setMode] = useState<
    'login' | 'register' | 'verify-otp' | 'forgot-password' | 'reset-password'
  >('login');
  const [identifier, setIdentifier] = useState(
    () => localStorage.getItem('pymet_remember_id') ?? '',
  );
  const [rememberMe, setRememberMe] = useState(
    () => Boolean(localStorage.getItem('pymet_remember_id')),
  );
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [defaultCurrency, setDefaultCurrency] = useState('INR');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [pendingAuth, setPendingAuth] = useState<AuthResponse | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showInstallHint, setShowInstallHint] = useState(false);

  const passwordStrength = useMemo(() => {
    let score = 0;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[a-z]/.test(password)) score++;
    if (/\d/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;
    if (score <= 2) return { label: 'Weak', color: 'bg-rose-500', width: 'w-1/3' };
    if (score <= 4) return { label: 'Medium', color: 'bg-amber-500', width: 'w-2/3' };
    return { label: 'Strong', color: 'bg-emerald-500', width: 'w-full' };
  }, [password]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (mode === 'register') {
      if (!PASSWORD_REGEX.test(password)) {
        setError(
          'Password must be 8+ characters with 1 uppercase, 1 lowercase, 1 number, and 1 special symbol.',
        );
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (!acceptedTerms) {
        setError('Please accept the Terms & Conditions to continue.');
        return;
      }
    }

    if (mode === 'reset-password' && !PASSWORD_REGEX.test(password)) {
      setError(
        'Password must be 8+ characters with 1 uppercase, 1 lowercase, 1 number, and 1 special symbol.',
      );
      return;
    }

    setLoading(true);
    try {
      if (mode === 'forgot-password') {
        const res = await apiFetch<{ requested: boolean; devResetToken?: string }>(
          '/auth/forgot-password',
          {
            method: 'POST',
            body: JSON.stringify({ identifier }),
          },
        );
        setMode('reset-password');
        setInfo(
          res.devResetToken
            ? `Reset code (Dev mode): ${res.devResetToken}`
            : 'If your account exists, a password reset code has been sent to your email.',
        );
        return;
      }

      if (mode === 'reset-password') {
        await apiFetch('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken.trim(), newPassword: password }),
        });
        setPassword('');
        setResetToken('');
        setMode('login');
        setInfo('Password reset successful. Please sign in with your new password.');
        return;
      }

      if (mode === 'verify-otp') {
        await apiFetch('/auth/verify-email-otp', {
          method: 'POST',
          body: JSON.stringify({ email, otp }),
        });
        if (pendingAuth) {
          setStoredTokens({
            accessToken: pendingAuth.accessToken,
            refreshToken: pendingAuth.refreshToken,
          });
          onAuthenticated(pendingAuth.user);
        }
        return;
      }

      if (mode === 'login') {
        if (rememberMe && identifier.trim()) {
          localStorage.setItem('pymet_remember_id', identifier.trim());
        } else {
          localStorage.removeItem('pymet_remember_id');
        }
      }

      const res =
        mode === 'login'
          ? await apiFetch<AuthResponse>('/auth/login', {
              method: 'POST',
              body: JSON.stringify({
                identifier,
                password,
                deviceName: navigator.userAgent.slice(0, 80),
              }),
            })
          : await apiFetch<AuthResponse>('/auth/register', {
              method: 'POST',
              body: JSON.stringify({
                email: email || undefined,
                mobileNumber: mobileNumber || undefined,
                fullName,
                defaultCurrency,
                preferredLanguage: language === 'bn' ? 'BN' : 'EN',
                password,
                deviceName: navigator.userAgent.slice(0, 80),
              }),
            });

      if (mode === 'register' && email) {
        setPendingAuth(res);
        setMode('verify-otp');
        setInfo(
          res.devOtp
            ? `Email OTP sent (Dev mode OTP: ${res.devOtp})`
            : 'A 6-digit verification OTP has been sent to your email.',
        );
        return;
      }

      setStoredTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-x-hidden bg-[#F4F7FC] px-3 py-4 text-[#101828] dark:bg-slate-950 dark:text-slate-100 sm:px-6 lg:py-6">
      {/* Subtle Decorative Gradients */}
      <div className="pointer-events-none fixed -left-24 -top-24 h-80 w-80 rounded-full bg-[#0755D9]/10 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-24 -right-24 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />

      <div className="relative z-10 grid w-full max-w-5xl grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-10">
        {/* Left Section: Brand Introduction */}
        <div className="hidden space-y-5 lg:col-span-5 lg:block">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#0755D9]/20 bg-[#EAF2FF] px-3.5 py-1.5 text-xs font-semibold text-[#0755D9] dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
            <Sparkles className="h-3.5 w-3.5" />
            Smart Group Expense & Tally Ledger
          </div>

          <h2 className="text-3xl font-extrabold leading-tight tracking-tight text-[#101828] dark:text-white xl:text-4xl">
            Split bills fairly. Settle with confidence.
          </h2>

          <p className="text-sm leading-relaxed text-[#64748B] dark:text-slate-300">
            Track group trips, room sharing, and private personal finances with exact integer ledger
            math, two-party settlement approvals, and instant sync across mobile & desktop.
          </p>

          <div className="space-y-2.5 pt-1">
            <div className="flex items-center gap-3 rounded-2xl border border-[#E2E8F0] bg-white/90 px-4 py-3 text-xs font-semibold text-[#101828] shadow-sm dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAF2FF] text-[#0755D9]">
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <span>6 Split Modes · Multi-Payer · Live Preview</span>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-[#E2E8F0] bg-white/90 px-4 py-3 text-xs font-semibold text-[#101828] shadow-sm dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAF2FF] text-[#0755D9]">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <span>Two-Party Settlement Approval & Tally PDF/Excel</span>
            </div>

            <div className="flex items-center gap-3 rounded-2xl border border-[#E2E8F0] bg-white/90 px-4 py-3 text-xs font-semibold text-[#101828] shadow-sm dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAF2FF] text-[#0755D9]">
                <Smartphone className="h-4 w-4" />
              </div>
              <span>Installable Android & iOS Mobile App (PWA)</span>
            </div>
          </div>
        </div>

        {/* Right Section: Authentication Card */}
        <div className="mx-auto w-full max-w-md space-y-3.5 lg:col-span-7 lg:max-w-lg">
          {/* Top Brand + Language + Chrome Install */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0755D9] text-lg font-bold text-white shadow-md shadow-[#0755D9]/20">
                P
              </div>
              <div>
                <h1 className="text-lg font-bold leading-tight tracking-tight text-[#101828] dark:text-white">
                  {t(language, 'appName')}
                </h1>
                <p className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">
                  {t(language, 'tagline')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (canInstall && onInstallApp) onInstallApp();
                  else setShowInstallHint((v) => !v);
                }}
                title="Install App on Chrome / Android"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0755D9] shadow-sm transition hover:bg-[#EAF2FF] dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300"
              >
                <Chrome className="h-3.5 w-3.5" />
                <span>Install</span>
              </button>

              <select
                value={language}
                onChange={(e) => onChangeLanguage(e.target.value as Language)}
                aria-label="Language"
                className="rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#101828] shadow-sm focus:border-[#0755D9] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {showInstallHint ? (
            <div className="animate-fade-slide rounded-xl border border-blue-200 bg-[#EAF2FF] px-3.5 py-2 text-xs text-[#0755D9]">
              <strong>Install as App:</strong> In Chrome (on <code>https://</code> or{' '}
              <code>localhost</code>), tap <strong>⋮ Menu → Install App</strong>. On iPhone Safari,
              tap <strong>Share → Add to Home Screen</strong>.
            </div>
          ) : null}

          <div className="animate-fade-slide rounded-[18px] border border-[#E2E8F0] bg-white p-5 shadow-xl shadow-slate-200/60 dark:border-slate-800 dark:bg-slate-900 dark:shadow-none sm:p-6">
            {mode === 'login' || mode === 'register' ? (
              <div className="mb-4 flex gap-1 rounded-xl bg-[#F4F7FC] p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`flex-1 rounded-lg py-2 text-sm font-semibold transition-all ${
                    mode === 'login'
                      ? 'bg-white text-[#101828] shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-[#64748B] hover:text-[#101828] dark:text-slate-400'
                  }`}
                >
                  {t(language, 'login')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`flex-1 rounded-lg py-2 text-sm font-semibold transition-all ${
                    mode === 'register'
                      ? 'bg-white text-[#101828] shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-[#64748B] hover:text-[#101828] dark:text-slate-400'
                  }`}
                >
                  {t(language, 'register')}
                </button>
              </div>
            ) : (
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-bold">
                  {mode === 'verify-otp'
                    ? 'Verify Email OTP'
                    : mode === 'forgot-password'
                      ? 'Forgot Password'
                      : 'Reset Password'}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setInfo(null);
                  }}
                  className="text-xs font-semibold text-[#0755D9] hover:underline"
                >
                  Back to Sign In
                </button>
              </div>
            )}

            {error ? (
              <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700">
                {error}
              </div>
            ) : null}
            {info ? (
              <div className="mb-3 break-all rounded-xl border border-blue-200 bg-[#EAF2FF] px-3.5 py-2 text-xs font-medium text-[#0755D9]">
                {info}
              </div>
            ) : null}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              {mode === 'verify-otp' ? (
                <>
                  <p className="text-xs text-[#64748B]">
                    Enter the 6-digit OTP sent to <strong>{email}</strong>
                  </p>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="000000"
                    className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-center text-lg font-bold tracking-widest focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <Button type="submit" size="lg" className="w-full bg-[#0755D9]" disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {loading ? 'Verifying...' : 'Verify & Continue'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full"
                    onClick={() =>
                      void apiFetch<{ devOtp?: string }>('/auth/resend-otp', {
                        method: 'POST',
                        body: JSON.stringify({ email }),
                      }).then((r) =>
                        setInfo(r.devOtp ? `New Dev OTP: ${r.devOtp}` : 'New OTP sent to your email.'),
                      )
                    }
                  >
                    Resend OTP
                  </Button>
                </>
              ) : mode === 'forgot-password' ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Registered Email or Mobile Number
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="you@example.com or +91..."
                      className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <Button type="submit" size="lg" className="w-full bg-[#0755D9]" disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {loading ? 'Sending...' : 'Send Reset OTP / Code'}
                  </Button>
                </>
              ) : mode === 'reset-password' ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Reset Code</label>
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      placeholder="Paste reset code from email"
                      className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">New Password</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="8+ chars, A-Z, a-z, 0-9, !@#$"
                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 pr-10 text-sm focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#101828]"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <Button type="submit" size="lg" className="w-full bg-[#0755D9]" disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {loading ? 'Resetting...' : 'Reset Password'}
                  </Button>
                </>
              ) : mode === 'login' ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Email or Mobile Number
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="you@example.com or +91..."
                      className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm transition focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="block text-xs font-semibold">Password</label>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot-password');
                          setError(null);
                          setInfo(null);
                        }}
                        className="text-xs font-semibold text-[#0755D9] hover:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 pr-10 text-sm transition focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#101828]"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#64748B] dark:text-slate-400">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-slate-300 text-[#0755D9] focus:ring-[#0755D9]"
                    />
                    <span>Remember me</span>
                  </label>

                  <Button type="submit" size="lg" className="w-full bg-[#0755D9] hover:bg-[#0645b5]" disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {loading ? 'Signing in...' : t(language, 'login')}
                  </Button>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Full Name</label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Your full name"
                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Email Address</label>
                      <input
                        type="email"
                        required={!mobileNumber}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Mobile (optional)</label>
                      <input
                        type="tel"
                        value={mobileNumber}
                        onChange={(e) => setMobileNumber(e.target.value)}
                        placeholder="+9198..."
                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Default Currency</label>
                      <select
                        value={defaultCurrency}
                        onChange={(e) => setDefaultCurrency(e.target.value)}
                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                      >
                        {SUPPORTED_CURRENCIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Password</label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="8+ chars, A-Z, 0-9, !@#"
                          className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 pr-9 text-sm focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B]"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Confirm Password</label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm focus:border-[#0755D9] focus:outline-none focus:ring-2 focus:ring-[#0755D9]/20 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>

                  {password ? (
                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                        <div
                          className={`h-full transition-all ${passwordStrength.color} ${passwordStrength.width}`}
                        />
                      </div>
                      <p className="text-[11px] text-[#64748B]">
                        Strength: <strong>{passwordStrength.label}</strong> (needs A-Z, a-z, 0-9,
                        symbol)
                      </p>
                    </div>
                  ) : null}

                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#64748B] dark:text-slate-400">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="rounded border-slate-300 text-[#0755D9] focus:ring-[#0755D9]"
                    />
                    <span>I agree to the Terms & Conditions</span>
                  </label>

                  <Button type="submit" size="lg" className="w-full bg-[#0755D9] hover:bg-[#0645b5]" disabled={loading}>
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {loading ? 'Creating account...' : t(language, 'register')}
                  </Button>
                </>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
