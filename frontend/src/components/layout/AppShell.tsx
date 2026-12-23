import {
  ArrowLeftRight,
  Bell,
  FileBarChart,
  Home,
  Moon,
  Settings,
  Sun,
  Users,
  Wallet,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { SUPPORTED_LANGUAGES, t, type Language } from '../../i18n/translations';

export type NavTab =
  | 'home'
  | 'personal'
  | 'groups'
  | 'settlements'
  | 'reports'
  | 'notifications'
  | 'settings';

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  unreadNotifications?: number;
  children: ReactNode;
}

const navItems: { id: NavTab; key: string; icon: typeof Home }[] = [
  { id: 'home', key: 'dashboard', icon: Home },
  { id: 'personal', key: 'personal', icon: Wallet },
  { id: 'groups', key: 'groups', icon: Users },
  { id: 'settlements', key: 'settlements', icon: ArrowLeftRight },
  { id: 'reports', key: 'reports', icon: FileBarChart },
];

export function AppShell({
  activeTab,
  onSelectTab,
  language,
  onChangeLanguage,
  theme,
  onToggleTheme,
  unreadNotifications = 0,
  children,
}: AppShellProps) {
  return (
    <div className="min-h-screen overflow-x-clip bg-slate-50 pb-20 text-slate-900 dark:bg-slate-950 dark:text-slate-100 md:pb-0 md:pl-64">
      {/* Desktop Sidebar */}
      <aside className="hidden md:fixed md:inset-y-0 md:left-0 md:flex md:w-64 md:flex-col md:border-r md:border-slate-200 md:bg-white dark:md:border-slate-800 dark:md:bg-slate-900">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 font-bold text-white">
            P
          </div>
          <div>
            <p className="text-sm font-bold">PymetSharing</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'en' ? 'Expense & Ledger' : 'খরচ ও হিসাব'}
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Main Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span>{t(language, item.key)}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
              activeTab === 'settings'
                ? 'bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-blue-300'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            <Settings className="h-5 w-5 shrink-0" />
            <span>{language === 'en' ? 'Settings' : 'সেটিংস'}</span>
          </button>
        </nav>

        <div className="space-y-2 border-t border-slate-200 p-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <span>{theme === 'dark' ? 'Dark Theme' : 'Light Theme'}</span>
            {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
          <select
            value={language}
            onChange={(e) => onChangeLanguage(e.target.value as Language)}
            aria-label="Language"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {SUPPORTED_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </aside>

      {/* Fixed Top Header (stays pinned while scrolling on mobile & desktop) */}
      <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 sm:h-16 sm:px-6 md:left-64">
        <div className="flex items-center gap-2 md:hidden">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">
            P
          </div>
          <span className="text-base font-bold">PymetSharing</span>
        </div>
        <div className="hidden md:block">
          <h1 className="text-base font-semibold">
            {activeTab === 'settings'
              ? t(language, 'settings')
              : activeTab === 'notifications'
                ? t(language, 'notifications')
                : t(language, navItems.find((i) => i.id === activeTab)?.key ?? 'dashboard')}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => onSelectTab('notifications')}
            aria-label="Notifications"
            className={`relative flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
              activeTab === 'notifications'
                ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-blue-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <Bell className="h-5 w-5" />
            {unreadNotifications > 0 ? (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-owed-600" />
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            aria-label="Settings"
            className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors md:hidden ${
              activeTab === 'settings'
                ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-blue-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <Settings className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-3 pb-4 pt-[68px] sm:px-6 sm:pb-6 sm:pt-20">{children}</main>

      {/* Mobile Bottom Navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:hidden"
        aria-label="Mobile Navigation"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex min-h-[58px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-medium ${
                isActive
                  ? 'text-brand-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="truncate">{t(language, item.key)}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
