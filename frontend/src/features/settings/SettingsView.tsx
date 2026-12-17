import { LogOut, Monitor, Moon, Shield, Sun } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { SUPPORTED_LANGUAGES, type Language } from '../../i18n/translations';
import { apiFetch } from '../../lib/api';
import { SUPPORTED_CURRENCIES } from '../../lib/currencies';
import type { UserProfile } from '../auth/AuthView';

interface SessionItem {
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  lastActiveAt: string;
}

interface SettingsViewProps {
  user: UserProfile;
  theme: 'light' | 'dark';
  language: Language;
  onToggleTheme: () => void;
  onChangeLanguage: (lang: Language) => void;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
  onLogoutAll: () => void;
}

export function SettingsView({
  user,
  theme,
  language,
  onToggleTheme,
  onChangeLanguage,
  onUserUpdated,
  onLogout,
  onLogoutAll,
}: SettingsViewProps) {
  const [defaultCurrency, setDefaultCurrency] = useState(user.defaultCurrency || 'INR');
  const [fullName, setFullName] = useState(user.fullName);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    const list = await apiFetch<SessionItem[]>('/auth/sessions').catch(() => []);
    setSessions(list);
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  async function savePreferences(nextCurrency = defaultCurrency) {
    setSavedMsg(null);
    const updated = await apiFetch<UserProfile>('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({
        fullName: fullName.trim() || user.fullName,
        defaultCurrency: nextCurrency,
        preferredLanguage: language === 'bn' ? 'BN' : 'EN',
      }),
    });
    onUserUpdated(updated);
    setSavedMsg('Preferences saved. Existing transactions keep their original currency.');
  }

  async function revokeSession(sessionId: string) {
    await apiFetch(`/auth/sessions/${sessionId}`, { method: 'DELETE' });
    await loadSessions();
  }

  return (
    <div className="space-y-5">
      {savedMsg ? (
        <div className="rounded-xl border border-emerald-200 bg-receivable-50 px-4 py-2.5 text-xs font-medium text-receivable-700">
          {savedMsg}
        </div>
      ) : null}

      <Card>
        <h2 className="mb-4 text-base font-bold">Appearance & Preferences</h2>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
            <div>
              <p className="text-sm font-semibold">App Theme</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Switch between Light and Dark mode
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={onToggleTheme}>
              {theme === 'dark' ? (
                <>
                  <Moon className="h-4 w-4" /> Dark Mode
                </>
              ) : (
                <>
                  <Sun className="h-4 w-4" /> Light Mode
                </>
              )}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
            <div>
              <p className="text-sm font-semibold">Default Currency</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Used for new personal transactions & groups (never converts past entries)
              </p>
            </div>
            <select
              value={defaultCurrency}
              onChange={(e) => {
                setDefaultCurrency(e.target.value);
                void savePreferences(e.target.value);
              }}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
            <div>
              <p className="text-sm font-semibold">Language</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose your preferred interface language
              </p>
            </div>
            <select
              value={language}
              onChange={(e) => onChangeLanguage(e.target.value as Language)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="mb-4 text-base font-bold">Profile</h2>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <Button onClick={() => void savePreferences()}>Save Name</Button>
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Account: {user.email ?? user.mobileNumber} · Role: {user.platformRole}
        </p>
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-brand-600" />
            <h2 className="text-base font-bold">Active Devices & Sessions</h2>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onLogout}>
              <LogOut className="h-4 w-4" /> Sign Out
            </Button>
            <Button size="sm" variant="danger" onClick={onLogoutAll}>
              Sign Out All
            </Button>
          </div>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {sessions.map((s) => (
            <div key={s.id} className="flex items-center justify-between py-2.5 text-sm">
              <div className="flex items-center gap-2.5">
                <Monitor className="h-4 w-4 text-slate-400" />
                <div>
                  <p className="font-medium">{s.deviceName ?? 'Web Session'}</p>
                  <p className="text-xs text-slate-500">
                    {s.ipAddress ?? 'Local'} · Active {s.lastActiveAt.slice(0, 10)}
                  </p>
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => void revokeSession(s.id)}>
                Revoke
              </Button>
            </div>
          ))}
          {sessions.length === 0 ? <Badge tone="neutral">Current session active</Badge> : null}
        </div>
      </Card>
    </div>
  );
}
