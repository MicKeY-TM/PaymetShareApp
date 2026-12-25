import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { AppShell, type NavTab } from './components/layout/AppShell';
import { Badge } from './components/ui/Badge';
import { Button } from './components/ui/Button';
import { Card } from './components/ui/Card';
import { AuthView, type UserProfile } from './features/auth/AuthView';
import { EnterpriseAdminView, type AdminSection } from './features/admin/EnterpriseAdminView';
import { DashboardView } from './features/dashboard/DashboardView';
import { GroupsListView } from './features/groups/GroupsListView';
import { GroupWorkspaceView } from './features/groups/GroupWorkspaceView';
import { PersonalFinanceView } from './features/personal/PersonalFinanceView';
import { ReportsView } from './features/reports/ReportsView';
import { SettingsView } from './features/settings/SettingsView';
import { SettlementsView } from './features/settlements/SettlementsView';
import { t, type Language } from './i18n/translations';
import {
  apiFetch,
  getOfflineDrafts,
  getStoredTokens,
  removeOfflineDraft,
  setStoredTokens,
} from './lib/api';
import { formatIst, playNotificationSound } from './lib/sound';

interface NotificationItem {
  id: string;
  groupId?: string | null;
  type: string;
  titleKey: string;
  bodyKey?: string;
  paramsJson?: Record<string, unknown>;
  isRead: boolean;
  createdAt: string;
}

function formatNotificationText(n: NotificationItem): { title: string; body: string } {
  const p = (n.paramsJson ?? {}) as Record<string, string | undefined>;
  if (p.kind === 'CHAT_MESSAGE' || n.titleKey === 'notification.chat_message.title') {
    return {
      title: `Message from ${p.senderName ?? 'Member'}${p.groupName ? ` · ${p.groupName}` : ''}`,
      body: p.preview ?? 'New group chat message',
    };
  }
  if (n.type === 'EXPENSE_CREATED') {
    return {
      title: `New Expense: ${p.title ?? 'Group Expense'}`,
      body: p.amountFormatted ? `Amount: ${p.amountFormatted}` : 'A new shared expense was added',
    };
  }
  if (n.type === 'EXPENSE_UPDATED') {
    return {
      title: `Expense Updated: ${p.title ?? 'Group Expense'}`,
      body: p.reason ? `Reported: ${p.reason}` : p.amountFormatted ? `Updated amount: ${p.amountFormatted}` : 'An expense was updated',
    };
  }
  if (n.type === 'EXPENSE_REVERSED') {
    return {
      title: `Expense Reversed: ${p.title ?? 'Entry'}`,
      body: 'Reversed by group admin. Please review.',
    };
  }
  if (n.type === 'SETTLEMENT_REQUESTED') {
    return {
      title: 'Payment Requested',
      body: 'A group member requested settlement.',
    };
  }
  if (n.type === 'SETTLEMENT_MARKED_PAID') {
    return {
      title: 'Payment Marked as Paid',
      body: p.paymentMethod ? `Method: ${p.paymentMethod} — awaiting your approval` : 'Awaiting your approval',
    };
  }
  if (n.type === 'SETTLEMENT_APPROVED') {
    return {
      title: 'Settlement Approved',
      body: 'Your payment has been approved and posted to the ledger.',
    };
  }
  if (n.type === 'SETTLEMENT_REJECTED') {
    return {
      title: p.reason ? 'Settlement Reported / Rejected' : 'Settlement Rejected',
      body: p.reason ?? 'Please check the settlement details.',
    };
  }
  return {
    title: n.type.replace(/_/g, ' '),
    body: p.preview ?? '',
  };
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const ADMIN_SECTIONS = new Set<AdminSection>([
  'dashboard',
  'users',
  'groups',
  'invitations',
  'analytics',
  'monitoring',
  'database',
  'email-settings',
  'security',
  'notifications',
  'audit-logs',
  'backups',
  'financial-monitoring',
  'settings',
  'system',
]);

function parseRoute(pathname: string): {
  tab: NavTab | 'secret-admin';
  groupId: string | null;
  adminSection?: AdminSection;
} {
  if (
    pathname === '/moni-mickey-krishna-admin' ||
    pathname === '/moni-mickey-krishna-admin/' ||
    pathname === '/moni-mickey-krishna-admin/admin' ||
    pathname === '/moni-mickey-krishna-admin/admin/' ||
    pathname === '/admin' ||
    pathname === '/admin/'
  ) {
    return { tab: 'secret-admin', groupId: null, adminSection: 'dashboard' };
  }
  const secretAdminMatch = pathname.match(/^\/moni-mickey-krishna-admin\/admin\/([^/]+)$/);
  if (secretAdminMatch) {
    const sec = secretAdminMatch[1] as AdminSection;
    return {
      tab: 'secret-admin',
      groupId: null,
      adminSection: ADMIN_SECTIONS.has(sec) ? sec : 'dashboard',
    };
  }
  const adminMatch = pathname.match(/^\/admin\/([^/]+)$/);
  if (adminMatch) {
    const sec = adminMatch[1] as AdminSection;
    return {
      tab: 'secret-admin',
      groupId: null,
      adminSection: ADMIN_SECTIONS.has(sec) ? sec : 'dashboard',
    };
  }
  const match = pathname.match(/^\/groups\/([^/]+)$/);
  if (match) return { tab: 'groups', groupId: match[1] };
  if (pathname === '/personal') return { tab: 'personal', groupId: null };
  if (pathname === '/groups') return { tab: 'groups', groupId: null };
  if (pathname === '/settlements') return { tab: 'settlements', groupId: null };
  if (pathname === '/reports') return { tab: 'reports', groupId: null };
  if (pathname === '/notifications') return { tab: 'notifications', groupId: null };
  if (pathname === '/settings') return { tab: 'settings', groupId: null };
  return { tab: 'home', groupId: null };
}

export function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  const [language, setLanguage] = useState<Language>('en');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('pymet_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [draftCount, setDraftCount] = useState(getOfflineDrafts().length);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'denied',
  );
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => (window.__deferredInstallPrompt as BeforeInstallPromptEvent | undefined) ?? null,
  );
  const [isInstalledApp] = useState<boolean>(() => {
    const standaloneMatch = window.matchMedia?.('(display-mode: standalone)').matches;
    const iosStandalone = Boolean(
      (window.navigator as unknown as { standalone?: boolean }).standalone,
    );
    return Boolean(standaloneMatch || iosStandalone);
  });

  useEffect(() => {
    const syncPrompt = () => {
      if (window.__deferredInstallPrompt) {
        setInstallPrompt(window.__deferredInstallPrompt as BeforeInstallPromptEvent);
      }
    };
    const handler = (e: Event) => {
      e.preventDefault();
      window.__deferredInstallPrompt = e;
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('pymet:install-ready', syncPrompt);
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('pymet:install-ready', syncPrompt);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('pymet_theme', theme);
  }, [theme]);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, '', path);
    setRoute(parseRoute(path));
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const syncOfflineDrafts = useCallback(async () => {
    const drafts = getOfflineDrafts();
    for (const d of drafts) {
      try {
        await apiFetch('/expenses', {
          method: 'POST',
          body: JSON.stringify(d.payload),
        });
        removeOfflineDraft(d.idempotencyKey);
      } catch {
        // Keep draft if sync fails
      }
    }
    setDraftCount(getOfflineDrafts().length);
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncOfflineDrafts();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncOfflineDrafts]);

  useEffect(() => {
    const tokens = getStoredTokens();
    if (!tokens) {
      setBooting(false);
      return;
    }
    apiFetch<UserProfile>('/auth/me')
      .then((profile) => setUser(profile))
      .catch(() => setStoredTokens(null))
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const invite = params.get('invite');
    if (invite) {
      navigate(`/groups?invite=${encodeURIComponent(invite)}`);
    }
  }, [user, navigate]);

  useEffect(() => {
    if (!user) return;
    const tokens = getStoredTokens();
    if (!tokens?.accessToken) return;

    void apiFetch<NotificationItem[]>('/notifications').then(setNotifications).catch(() => {});

    const socket = io('/ws', { auth: { token: tokens.accessToken } });
    socket.on('connect', () => {
      void apiFetch<NotificationItem[]>('/notifications').then(setNotifications).catch(() => {});
    });
    socket.on('notification', (payload?: { type?: string; senderName?: string; groupName?: string; preview?: string }) => {
      playNotificationSound();
      void apiFetch<NotificationItem[]>('/notifications').then(setNotifications).catch(() => {});
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const title =
          payload?.type === 'CHAT_MESSAGE'
            ? `${payload.senderName ?? 'Group Chat'}${payload.groupName ? ` (${payload.groupName})` : ''}`
            : 'PymetSharing Update';
        const body =
          payload?.preview ??
          (payload?.type ? payload.type.replace(/_/g, ' ') : 'New group or settlement activity');
        if ('serviceWorker' in navigator) {
          void navigator.serviceWorker.ready
            .then((reg) =>
              reg.showNotification(title, {
                body,
                icon: '/icon-192.png',
                badge: '/icon-192.png',
                tag: `pymet-${Date.now()}`,
                renotify: true,
                silent: false,
                vibrate: [200, 100, 200],
              } as NotificationOptions),
            )
            .catch(() => {});
        } else {
          new Notification(title, { body, icon: '/icon-192.png' });
        }
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [user]);

  async function handleLogoutAll() {
    await apiFetch('/auth/logout-all', { method: 'POST' }).catch(() => {});
    setStoredTokens(null);
    setUser(null);
  }

  function handleSelectTab(tab: NavTab) {
    if (tab === 'notifications' && route.tab === 'notifications') {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        navigate('/');
      }
      return;
    }
    if (tab === 'home') navigate('/');
    else navigate(`/${tab}`);
  }

  if (route.tab === 'secret-admin') {
    return (
      <div className="min-h-screen bg-slate-50 p-3 sm:p-6 dark:bg-slate-950">
        <div className="mx-auto max-w-7xl">
          <EnterpriseAdminView
            user={user}
            section={route.adminSection ?? 'dashboard'}
            onNavigateSection={(sec) => navigate(`/moni-mickey-krishna-admin/admin/${sec}`)}
            onUnlocked={() => {
              if (user) {
                void apiFetch<UserProfile>('/auth/me')
                  .then((profile) => setUser(profile))
                  .catch(() => {});
              }
            }}
            onExit={() => navigate('/')}
          />
        </div>
      </div>
    );
  }

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        Loading PymetSharing...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        language={language}
        onChangeLanguage={setLanguage}
        onAuthenticated={(u) => setUser(u)}
        isInstalledApp={isInstalledApp}
        canInstall={!isInstalledApp && Boolean(installPrompt)}
        onInstallApp={() => {
          if (!installPrompt) return;
          void installPrompt.prompt();
          void installPrompt.userChoice.then(() => {
            window.__deferredInstallPrompt = null;
            setInstallPrompt(null);
          });
        }}
      />
    );
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <AppShell
      activeTab={route.tab}
      onSelectTab={handleSelectTab}
      language={language}
      onChangeLanguage={setLanguage}
      theme={theme}
      onToggleTheme={() => setTheme((p) => (p === 'light' ? 'dark' : 'light'))}
      unreadNotifications={unreadCount}
    >
      <div className="space-y-4">
        {installPrompt ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-brand-50 px-4 py-2.5 text-xs text-brand-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
            <span className="font-medium">Install PymetSharing as a mobile/desktop app</span>
            <Button
              size="sm"
              onClick={() => {
                void installPrompt.prompt();
                void installPrompt.userChoice.then(() => setInstallPrompt(null));
              }}
            >
              Install App
            </Button>
          </div>
        ) : null}

        {notifPerm === 'default' ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-brand-50 px-4 py-2 text-xs text-brand-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
            <span className="font-medium">
              Allow phone notifications for instant chat, expense & settlement alerts
            </span>
            <Button
              size="sm"
              onClick={() =>
                void Notification.requestPermission().then((p) => setNotifPerm(p))
              }
            >
              Allow Alerts
            </Button>
          </div>
        ) : null}

        {!isOnline ? (
          <div className="rounded-xl border border-amber-200 bg-pending-50 px-4 py-2.5 text-xs font-medium text-pending-700">
            {t(language, 'offlineBanner')}
          </div>
        ) : null}

        {draftCount > 0 && isOnline ? (
          <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-brand-50 px-4 py-2.5 text-xs text-brand-700">
            <span>{draftCount} offline expense draft(s) ready to sync.</span>
            <Button size="sm" onClick={() => void syncOfflineDrafts()}>
              {t(language, 'syncNow')}
            </Button>
          </div>
        ) : null}

        {route.tab === 'home' ? (
          <DashboardView
            user={user}
            onOpenGroup={(gid) => navigate(`/groups/${gid}`)}
            onOpenSettlements={() => navigate('/settlements')}
          />
        ) : null}

        {route.tab === 'personal' ? (
          <PersonalFinanceView currency={user.defaultCurrency || 'INR'} />
        ) : null}

        {route.tab === 'groups' && !route.groupId ? (
          <GroupsListView
            defaultCurrency={user.defaultCurrency || 'INR'}
            onOpenGroup={(gid) => navigate(`/groups/${gid}`)}
          />
        ) : null}

        {route.tab === 'groups' && route.groupId ? (
          <GroupWorkspaceView
            groupId={route.groupId}
            currentUserId={user.id}
            onBack={() => navigate('/groups')}
            onDeleted={() => navigate('/groups')}
          />
        ) : null}

        {route.tab === 'settlements' ? <SettlementsView currentUserId={user.id} /> : null}

        {route.tab === 'reports' ? <ReportsView /> : null}

        {route.tab === 'settings' ? (
          <SettingsView
            user={user}
            theme={theme}
            language={language}
            onToggleTheme={() => setTheme((p) => (p === 'light' ? 'dark' : 'light'))}
            onChangeLanguage={setLanguage}
            onUserUpdated={(u) => setUser(u)}
            onLogout={() => {
              setStoredTokens(null);
              setUser(null);
            }}
            onLogoutAll={() => void handleLogoutAll()}
          />
        ) : null}

        {route.tab === 'notifications' ? (
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">{t(language, 'notifications')}</h3>
              <div className="flex flex-wrap gap-2">
                {typeof Notification !== 'undefined' && Notification.permission !== 'granted' ? (
                  <Button
                    size="sm"
                    onClick={() => void Notification.requestPermission()}
                  >
                    Enable Mobile Alerts
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void apiFetch('/notifications/read-all', { method: 'POST' }).then(() =>
                      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true }))),
                    )
                  }
                >
                  Mark All Read
                </Button>
              </div>
            </div>
            {notifications.length === 0 ? (
              <p className="text-sm text-slate-500">No notifications yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {notifications.map((n) => {
                  const formatted = formatNotificationText(n);
                  const targetGroupId =
                    n.groupId ??
                    (typeof n.paramsJson?.groupId === 'string' ? n.paramsJson.groupId : null);
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        if (!n.isRead) {
                          void apiFetch(`/notifications/${n.id}/read`, { method: 'POST' })
                            .then(() =>
                              setNotifications((prev) =>
                                prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)),
                              ),
                            )
                            .catch(() => {});
                        }
                        if (targetGroupId) {
                          navigate(`/groups/${targetGroupId}`);
                        }
                      }}
                      className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatted.title}
                        </p>
                        {formatted.body ? (
                          <p className="truncate text-xs text-slate-600 dark:text-slate-300">
                            {formatted.body}
                          </p>
                        ) : null}
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {formatIst(n.createdAt)} IST
                        </p>
                      </div>
                      <Badge tone={n.isRead ? 'neutral' : 'brand'}>
                        {n.isRead ? 'Read' : 'New'}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        ) : null}
      </div>
    </AppShell>
  );
}

export default App;
