import { Eye, EyeOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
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
}

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$/;

export function AuthView({ language, onChangeLanguage, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<
    'login' | 'register' | 'verify-otp' | 'forgot-password' | 'reset-password'
  >('login');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [defaultCurrency, setDefaultCurrency] = useState('INR');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [pendingAuth, setPendingAuth] = useState<AuthResponse | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if ((mode === 'register' || mode === 'reset-password') && !PASSWORD_REGEX.test(password)) {
      setError(
        'Password must be 8+ characters and include 1 uppercase, 1 lowercase, 1 number, and 1 special symbol.',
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
            ? `Reset token (Dev mode): ${res.devResetToken}`
            : 'If your account exists, a password reset token has been sent.',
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
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-blue-600/10 via-slate-50 to-emerald-500/10 p-4 dark:from-slate-950 dark:via-slate-900 dark:to-blue-950/30">
      <div className="grid w-full max-w-4xl grid-cols-1 items-center gap-6 md:grid-cols-12">
        <div className="hidden space-y-5 md:col-span-5 md:block">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white/80 px-3 py-1 text-xs font-semibold text-brand-700 shadow-sm dark:border-blue-900 dark:bg-slate-900/80 dark:text-blue-300">
            Smart Group Expense & Tally Ledger
          </div>
          <h2 className="text-3xl font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white">
            Split bills fairly. Settle with confidence.
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Track group trips, room sharing, and private personal finances with exact integer ledger
            math, two-party settlement approvals, and instant sync across mobile & desktop.
          </p>
          <div className="space-y-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <div className="rounded-xl bg-white/80 px-3.5 py-2.5 shadow-sm dark:bg-slate-900/80">
              6 Split Modes · Multi-Payer · Live Preview
            </div>
            <div className="rounded-xl bg-white/80 px-3.5 py-2.5 shadow-sm dark:bg-slate-900/80">
              Two-Party Settlement Approval & Tally PDF/Excel
            </div>
            <div className="rounded-xl bg-white/80 px-3.5 py-2.5 shadow-sm dark:bg-slate-900/80">
              Installable Android & iOS Mobile App (PWA)
            </div>
          </div>
        </div>

        <div className="w-full space-y-4 md:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-brand-700 text-xl font-bold text-white shadow-md">
                P
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  {t(language, 'appName')}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t(language, 'tagline')}
                </p>
              </div>
            </div>
            <select
              value={language}
              onChange={(e) => onChangeLanguage(e.target.value as Language)}
              aria-label="Language"
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <Card className="border-slate-200/80 bg-white/95 p-5 shadow-xl backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 sm:p-6">
          {mode === 'login' || mode === 'register' ? (
            <div className="mb-5 flex gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex-1 rounded-lg py-2.5 text-sm font-semibold transition-all ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t(language, 'login')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`flex-1 rounded-lg py-2.5 text-sm font-semibold transition-all ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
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
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                Back to Sign In
              </button>
            </div>
          )}

          {error ? (
            <div className="mb-4 rounded-xl border border-rose-200 bg-owed-50 px-3.5 py-2.5 text-xs font-medium text-owed-700">
              {error}
            </div>
          ) : null}
          {info ? (
            <div className="mb-4 rounded-xl border border-blue-200 bg-brand-50 px-3.5 py-2.5 text-xs font-medium text-brand-700 break-all">
              {info}
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            {mode === 'verify-otp' ? (
              <>
                <p className="text-xs text-slate-500">
                  Enter the 6-digit OTP sent to <strong>{email}</strong>
                </p>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="6-digit OTP"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-center text-lg font-bold tracking-widest dark:border-slate-700 dark:bg-slate-800"
                />
                <Button type="submit" size="lg" className="w-full" disabled={loading}>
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
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={loading}>
                  {loading ? 'Requesting...' : 'Request Reset Token'}
                </Button>
              </>
            ) : mode === 'reset-password' ? (
              <>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Reset Token</label>
                  <input
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste reset token"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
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
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={loading}>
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
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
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
                      className="text-xs font-semibold text-brand-600 hover:underline"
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
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={loading}>
                  {loading ? 'Signing in...' : t(language, 'login')}
                </Button>
              </>
            ) : (
              <>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Email</label>
                  <input
                    type="email"
                    required={!mobileNumber}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Mobile (optional)</label>
                    <input
                      type="tel"
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="+9198..."
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Default Currency</label>
                    <select
                      value={defaultCurrency}
                      onChange={(e) => setDefaultCurrency(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                    >
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="8+ chars, A-Z, a-z, 0-9, !@#$"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Must include uppercase, lowercase, number, and special symbol.
                  </p>
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={loading}>
                  {loading ? 'Creating account...' : t(language, 'register')}
                </Button>
              </>
            )}
          </form>
        </Card>
        </div>
      </div>
    </div>
  );
}
