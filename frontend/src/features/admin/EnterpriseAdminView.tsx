import {
  Activity,
  AlertTriangle,
  Archive,
  BarChart3,
  Bell,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Menu,
  RefreshCw,
  Search,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Ticket,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { apiFetch } from '../../lib/api';
import { formatIst } from '../../lib/sound';
import type { UserProfile } from '../auth/AuthView';

export type AdminSection =
  | 'dashboard'
  | 'users'
  | 'groups'
  | 'invitations'
  | 'analytics'
  | 'monitoring'
  | 'database'
  | 'email-settings'
  | 'security'
  | 'notifications'
  | 'audit-logs'
  | 'backups'
  | 'financial-monitoring'
  | 'settings'
  | 'system';

interface NavItem {
  id: AdminSection;
  label: string;
  group: 'Overview' | 'Management' | 'Infrastructure' | 'Governance';
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Overview', icon: LayoutDashboard },
  { id: 'analytics', label: 'Analytics', group: 'Overview', icon: BarChart3 },
  { id: 'financial-monitoring', label: 'Financial Monitor', group: 'Overview', icon: Wallet },
  { id: 'users', label: 'Users', group: 'Management', icon: Users },
  { id: 'groups', label: 'Groups', group: 'Management', icon: FolderKanban },
  { id: 'invitations', label: 'Invitations', group: 'Management', icon: Ticket },
  { id: 'notifications', label: 'Announcements', group: 'Management', icon: Bell },
  { id: 'monitoring', label: 'Server Monitor', group: 'Infrastructure', icon: Activity },
  { id: 'database', label: 'Database', group: 'Infrastructure', icon: Database },
  { id: 'backups', label: 'Backups', group: 'Infrastructure', icon: HardDrive },
  { id: 'email-settings', label: 'SMTP & Email', group: 'Infrastructure', icon: Mail },
  { id: 'security', label: 'Security Center', group: 'Governance', icon: Shield },
  { id: 'audit-logs', label: 'Audit Logs', group: 'Governance', icon: FileText },
  { id: 'settings', label: 'Global Settings', group: 'Governance', icon: Settings },
  { id: 'system', label: 'System Info', group: 'Governance', icon: Server },
];

interface SystemSummary {
  nodeEnv: string;
  serverTimeIst: string;
  uptimeSeconds: number;
  dbStatus: string;
  dbLatencyMs: number;
  smtpConfigured: boolean;
  system: {
    platform: string;
    arch: string;
    cpuCores: number;
    cpuModel: string;
    loadAverage1m: number;
    totalRamMb: number;
    usedRamMb: number;
    freeRamMb: number;
    ramUsedPercent: number;
    nodeHeapUsedMb: number;
    diskTotalGb?: number | null;
    diskFreeGb?: number | null;
    diskUsedPercent?: number | null;
  };
  traffic: {
    totalRequests: number;
    requestsLastMinute: number;
    error4xxCount: number;
    error5xxCount: number;
    avgLatencyMs: number;
  };
  counts: {
    userCount: number;
    activeUserCount: number;
    suspendedUserCount: number;
    groupCount: number;
    archivedGroupCount: number;
    expenseCount: number;
    settlementCount: number;
    pendingSettlementCount: number;
    approvedSettlementCount: number;
    activeSessions: number;
    failedLogins24h: number;
  };
}

interface AdminUserRow {
  id: string;
  email: string | null;
  mobileNumber: string | null;
  fullName: string;
  platformRole: string;
  adminRole: string | null;
  adminMfaEnabled?: boolean;
  status: string;
  preferredCurrency: string;
  preferredLanguage: string;
  createdAt: string;
  lastLoginAt: string | null;
  _count?: { groupMemberships: number; sessions: number };
}

interface AdminGroupRow {
  id: string;
  name: string;
  type: string;
  currency: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  owner: { id: string; fullName: string; email: string | null };
  _count: { members: number; expenses: number; settlements: number };
}

interface InvitationRow {
  id: string;
  groupId: string;
  group: { name: string; currency: string };
  createdBy: { fullName: string; email: string | null };
  codePrefix: string;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

interface AnalyticsData {
  range: string;
  since: string;
  registrations: number;
  groupsCreated: number;
  expensesCreated: number;
  settlementsCreated: number;
  currencyBreakdown: Array<{ currency: string; count: number; totalMinor: string }>;
  categoryBreakdown: Array<{ category: string; count: number }>;
  dailySeries: Array<{ date: string; users: number; expenses: number }>;
}

interface DatabaseInfo {
  status: string;
  latencyMs: number;
  databaseSizeBytes: string;
  activeConnections: number;
  maxConnections: number;
  tables: Array<{ tableName: string; rowEstimate: string; totalBytes: string }>;
  backups: Array<{
    id: string;
    fileName: string;
    sizeBytes: string;
    checksumSha256: string;
    status: string;
    createdAt: string;
  }>;
}

interface SecurityInfo {
  failedLogins24h: number;
  lockouts24h: number;
  rateLimits24h: number;
  recentEvents: Array<{
    id: string;
    eventType: string;
    severity: string;
    ipAddress: string | null;
    createdAt: string;
    user?: { email: string | null; fullName: string } | null;
  }>;
}

interface FinancialMonitoringInfo {
  totals: {
    expensesCount: number;
    expensesVolumeMinor: string;
    settlementsCount: number;
    pendingSettlements: number;
    approvedSettlements: number;
    rejectedSettlements: number;
  };
  topGroups: Array<{
    id: string;
    name: string;
    currency: string;
    expenseCount: number;
    totalMinor: string;
  }>;
}

interface AuditLogRow {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  createdAt: string;
  actor: { fullName: string; email: string | null };
}

interface AnnouncementRow {
  id: string;
  titleEn: string;
  titleBn: string;
  bodyEn: string;
  bodyBn: string;
  isActive: boolean;
  createdAt: string;
}

interface EmailLogRow {
  id: string;
  recipient: string;
  subject: string;
  template: string | null;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

function formatMoneyMinor(minorStr: string, currency = 'INR'): string {
  const minor = Number(minorStr || 0);
  const major = minor / 100;
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

function formatBytes(bytesStr: string | number): string {
  const b = Number(bytesStr || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function EnterpriseAdminView({
  user,
  section,
  onNavigateSection,
  onUnlocked,
  onExit,
}: {
  user?: UserProfile | null;
  section: AdminSection;
  onNavigateSection: (s: AdminSection) => void;
  onUnlocked: () => void;
  onExit: () => void;
}) {
  const [authStatus, setAuthStatus] = useState<{
    loading: boolean;
    configured: boolean;
    username: string;
    authenticated: boolean;
    mfaRequired: boolean;
  }>({
    loading: true,
    configured: true,
    username: 'MicKeY',
    authenticated: false,
    mfaRequired: false,
  });
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [adminTotp, setAdminTotp] = useState('');
  const [showAdminPw, setShowAdminPw] = useState(false);
  const [authErr, setAuthErr] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Re-auth & MFA modals
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthTotp, setReauthTotp] = useState('');
  const [mfaOpen, setMfaOpen] = useState(false);
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  // Data states
  const [summary, setSummary] = useState<SystemSummary | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userTotal, setUserTotal] = useState(0);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [userPage, setUserPage] = useState(1);

  const [groups, setGroups] = useState<AdminGroupRow[]>([]);
  const [groupSearch, setGroupSearch] = useState('');
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [analyticsRange, setAnalyticsRange] = useState<'1h' | '24h' | '7d' | '30d' | '90d'>('30d');
  const [dbInfo, setDbInfo] = useState<DatabaseInfo | null>(null);
  const [secInfo, setSecInfo] = useState<SecurityInfo | null>(null);
  const [finInfo, setFinInfo] = useState<FinancialMonitoringInfo | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [annForm, setAnnForm] = useState({ titleEn: '', titleBn: '', bodyEn: '', bodyBn: '' });
  const [globalSettings, setGlobalSettings] = useState<Record<string, unknown>>({});

  // SMTP
  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFrom, setSmtpFrom] = useState('');
  const [testEmail, setTestEmail] = useState(user?.email ?? '');
  const [emailLogs, setEmailLogs] = useState<EmailLogRow[]>([]);

  const isAdmin = authStatus.authenticated || user?.platformRole === 'PLATFORM_ADMIN';

  const refreshAuthStatus = useCallback(async () => {
    try {
      const res = await apiFetch<{
        configured: boolean;
        username: string;
        authenticated: boolean;
        mfaRequired: boolean;
      }>('/admin/auth/status');
      setAuthStatus({ loading: false, ...res });
    } catch {
      setAuthStatus((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadSectionData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      if (section === 'dashboard' || section === 'monitoring' || section === 'system') {
        const sys = await apiFetch<SystemSummary>('/admin/system');
        setSummary(sys);
      }
      if (section === 'users') {
        const q = new URLSearchParams({
          page: String(userPage),
          limit: '15',
          ...(userSearch ? { q: userSearch } : {}),
          ...(userStatusFilter ? { status: userStatusFilter } : {}),
        });
        const res = await apiFetch<{ items: AdminUserRow[]; total: number }>(`/admin/users?${q.toString()}`);
        setUsers(res.items);
        setUserTotal(res.total);
      }
      if (section === 'groups') {
        const q = groupSearch ? `?q=${encodeURIComponent(groupSearch)}` : '';
        setGroups(await apiFetch<AdminGroupRow[]>(`/admin/groups${q}`));
      }
      if (section === 'invitations') {
        setInvitations(await apiFetch<InvitationRow[]>('/admin/invitations'));
      }
      if (section === 'analytics') {
        setAnalytics(await apiFetch<AnalyticsData>(`/admin/analytics?range=${analyticsRange}`));
      }
      if (section === 'database' || section === 'backups') {
        setDbInfo(await apiFetch<DatabaseInfo>('/admin/database'));
      }
      if (section === 'security') {
        setSecInfo(await apiFetch<SecurityInfo>('/admin/security'));
      }
      if (section === 'financial-monitoring') {
        setFinInfo(await apiFetch<FinancialMonitoringInfo>('/admin/financial-monitoring'));
      }
      if (section === 'audit-logs') {
        setAuditLogs(await apiFetch<AuditLogRow[]>('/admin/audit-logs?limit=100'));
      }
      if (section === 'notifications') {
        setAnnouncements(await apiFetch<AnnouncementRow[]>('/admin/announcements'));
      }
      if (section === 'settings') {
        setGlobalSettings(await apiFetch<Record<string, unknown>>('/admin/settings'));
      }
      if (section === 'email-settings') {
        const [smtp, logs] = await Promise.all([
          apiFetch<{ host: string; port: string; user: string; from: string }>('/admin/smtp'),
          apiFetch<EmailLogRow[]>('/admin/email-logs'),
        ]);
        setSmtpHost(smtp.host || 'smtp.gmail.com');
        setSmtpPort(smtp.port || '587');
        setSmtpUser(smtp.user || '');
        setSmtpFrom(smtp.from || '');
        setEmailLogs(logs);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin telemetry');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, section, userPage, userSearch, userStatusFilter, groupSearch, analyticsRange]);

  useEffect(() => {
    void loadSectionData();
  }, [loadSectionData]);

  async function handleAdminSetup(e: FormEvent) {
    e.preventDefault();
    setAuthErr(null);
    setAuthSubmitting(true);
    try {
      await apiFetch('/admin/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          password: adminPassword,
          confirmPassword: adminConfirmPassword,
        }),
      });
      setAdminPassword('');
      setAdminConfirmPassword('');
      await refreshAuthStatus();
      onUnlocked();
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : 'Failed to configure admin password');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleAdminLogin(e: FormEvent) {
    e.preventDefault();
    setAuthErr(null);
    setAuthSubmitting(true);
    try {
      await apiFetch('/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          password: adminPassword,
          totpCode: adminTotp || undefined,
        }),
      });
      setAdminPassword('');
      setAdminTotp('');
      await refreshAuthStatus();
      onUnlocked();
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : 'Invalid password');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleAdminLogout() {
    await apiFetch('/admin/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthStatus((prev) => ({ ...prev, authenticated: false }));
  }

  async function handleReauth(e: FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/admin/reauth', {
        method: 'POST',
        body: JSON.stringify({ password: reauthPassword, totpCode: reauthTotp || undefined }),
      });
      setReauthOpen(false);
      setReauthPassword('');
      setReauthTotp('');
      showToast('Re-authentication verified for 15 minutes');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Re-authentication failed');
    }
  }

  async function handleStartMfa() {
    try {
      const res = await apiFetch<{ secret: string }>('/admin/mfa/setup', { method: 'POST' });
      setMfaSecret(res.secret);
      setMfaOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not initiate MFA setup');
    }
  }

  async function handleEnableMfa(e: FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/admin/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode }),
      });
      setMfaOpen(false);
      setMfaCode('');
      setMfaSecret(null);
      showToast('Super Admin TOTP MFA enabled');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Invalid TOTP code');
    }
  }

  if (authStatus.loading && !isAdmin) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center text-sm text-slate-500">
        Verifying encrypted admin session...
      </div>
    );
  }

  if (!isAdmin) {
    const isSetup = !authStatus.configured;
    return (
      <div className="mx-auto flex min-h-[80vh] max-w-md items-center justify-center py-8">
        <Card className="w-full p-6 shadow-lg">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-sm">
              <Shield className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {isSetup ? 'First-Time Admin Setup' : 'Super Admin Control Center'}
              </h1>
              <p className="text-xs text-slate-500">
                Encrypted HttpOnly Cookie · Anti-Brute-Force Protected
              </p>
            </div>
          </div>

          <div className="mb-4 flex items-center justify-between rounded-xl border border-blue-200 bg-brand-50 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800">
            <span className="text-slate-600 dark:text-slate-300">Default Admin Account</span>
            <span className="font-mono font-bold text-brand-700 dark:text-brand-300">
              {authStatus.username || 'MicKeY'}
            </span>
          </div>

          <form onSubmit={isSetup ? handleAdminSetup : handleAdminLogin} className="space-y-4">
            <div className="relative">
              <input
                type={showAdminPw ? 'text' : 'password'}
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder={isSetup ? 'Create strong Super Admin password' : 'Enter MicKeY password'}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 pr-10 text-sm dark:border-slate-700 dark:bg-slate-800"
                required
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowAdminPw((s) => !s)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                aria-label="Toggle password visibility"
              >
                {showAdminPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {isSetup ? (
              <>
                <input
                  type={showAdminPw ? 'text' : 'password'}
                  value={adminConfirmPassword}
                  onChange={(e) => setAdminConfirmPassword(e.target.value)}
                  placeholder="Confirm Super Admin password"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  required
                />
                <p className="text-[11px] text-slate-500">
                  Minimum 8 chars with uppercase, lowercase, number, and symbol.
                </p>
              </>
            ) : authStatus.mfaRequired ? (
              <input
                value={adminTotp}
                onChange={(e) => setAdminTotp(e.target.value)}
                placeholder="6-digit TOTP Authenticator code"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                required
              />
            ) : null}

            {authErr ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {authErr}
              </div>
            ) : null}

            <div className="flex gap-2">
              <Button type="submit" className="flex-1" disabled={authSubmitting}>
                {authSubmitting
                  ? 'Verifying...'
                  : isSetup
                    ? 'Set Password & Open Admin'
                    : 'Sign In as MicKeY'}
              </Button>
              <Button type="button" variant="secondary" onClick={onExit}>
                App
              </Button>
            </div>
          </form>
        </Card>
      </div>
    );
  }

  const navGroups: Array<NavItem['group']> = ['Overview', 'Management', 'Infrastructure', 'Governance'];

  const renderNavContent = (onSelect?: () => void) => (
    <div className="flex h-full flex-col justify-between py-3">
      <div className="space-y-4 px-2">
        {navGroups.map((grp) => (
          <div key={grp}>
            {!sidebarCollapsed ? (
              <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {grp}
              </p>
            ) : null}
            <div className="space-y-0.5">
              {NAV_ITEMS.filter((n) => n.group === grp).map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigateSection(item.id);
                      onSelect?.();
                    }}
                    title={item.label}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium transition ${
                      active
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!sidebarCollapsed ? <span className="truncate">{item.label}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-200 px-2 pt-3 dark:border-slate-800">
        <button
          type="button"
          onClick={onExit}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ChevronLeft className="h-4 w-4 shrink-0" />
          {!sidebarCollapsed ? <span>Exit to User App</span> : null}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-[82vh] rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {/* Top Admin Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300"
            aria-label="Open admin menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:inline-flex dark:text-slate-300"
            aria-label="Toggle sidebar"
          >
            {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-brand-600" />
            <div>
              <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                PymetSharing Enterprise Admin
              </h1>
              <p className="text-[11px] text-slate-500">
                {NAV_ITEMS.find((n) => n.id === section)?.label ?? 'Dashboard'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setReauthOpen(true)}>
            <KeyRound className="mr-1 h-3.5 w-3.5" /> Re-Auth
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void handleStartMfa()}>
            <Lock className="mr-1 h-3.5 w-3.5" /> MFA Setup
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void loadSectionData()}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void handleAdminLogout()}>
            <LogOut className="mr-1 h-3.5 w-3.5" /> Lock
          </Button>
        </div>
      </div>

      {toast ? (
        <div className="mx-4 mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
          {toast}
        </div>
      ) : null}

      {errorMsg ? (
        <div className="mx-4 mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
          {errorMsg}
        </div>
      ) : null}

      {/* Mobile Drawer */}
      {mobileDrawerOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 w-64 bg-white shadow-xl dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <span className="text-sm font-bold">Admin Navigation</span>
              <button type="button" onClick={() => setMobileDrawerOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[calc(100vh-56px)] overflow-y-auto">
              {renderNavContent(() => setMobileDrawerOpen(false))}
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden shrink-0 border-r border-slate-200 transition-all lg:block dark:border-slate-800 ${
            sidebarCollapsed ? 'w-14' : 'w-56'
          }`}
        >
          {renderNavContent()}
        </aside>

        {/* Main Workspace */}
        <main className="min-w-0 flex-1 p-4">
          {section === 'dashboard' && summary ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Registered Users</p>
                  <p className="mt-1 text-xl font-bold">{summary.counts.userCount}</p>
                  <p className="text-[11px] text-emerald-600">
                    {summary.counts.activeUserCount} active · {summary.counts.suspendedUserCount} suspended
                  </p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Groups</p>
                  <p className="mt-1 text-xl font-bold">{summary.counts.groupCount}</p>
                  <p className="text-[11px] text-slate-500">
                    {summary.counts.archivedGroupCount} archived
                  </p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Expenses & Settlements</p>
                  <p className="mt-1 text-xl font-bold">{summary.counts.expenseCount}</p>
                  <p className="text-[11px] text-amber-600">
                    {summary.counts.pendingSettlementCount} pending / {summary.counts.approvedSettlementCount} approved
                  </p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">RAM & CPU Load</p>
                  <p className="mt-1 text-xl font-bold">{summary.system.ramUsedPercent}%</p>
                  <p className="text-[11px] text-slate-500">
                    {summary.system.usedRamMb}/{summary.system.totalRamMb} MB · Load {summary.system.loadAverage1m}
                  </p>
                </Card>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <Card className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">PostgreSQL Health</span>
                    <Badge tone={summary.dbStatus === 'connected' ? 'receivable' : 'owed'}>
                      {summary.dbStatus}
                    </Badge>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">Query latency: {summary.dbLatencyMs} ms</p>
                  <p className="text-xs text-slate-500">Active sessions: {summary.counts.activeSessions}</p>
                </Card>
                <Card className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">API Traffic</span>
                    <Badge tone="neutral">{summary.traffic.requestsLastMinute}/min</Badge>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    Total requests: {summary.traffic.totalRequests} · Avg {summary.traffic.avgLatencyMs} ms
                  </p>
                  <p className="text-xs text-slate-500">
                    4xx: {summary.traffic.error4xxCount} · 5xx: {summary.traffic.error5xxCount}
                  </p>
                </Card>
                <Card className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Security & SMTP</span>
                    <Badge tone={summary.smtpConfigured ? 'receivable' : 'pending'}>
                      {summary.smtpConfigured ? 'SMTP Ready' : 'SMTP Unset'}
                    </Badge>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    Failed logins (24h): {summary.counts.failedLogins24h}
                  </p>
                  <p className="text-xs text-slate-500">IST: {formatIst(summary.serverTimeIst)}</p>
                </Card>
              </div>
            </div>
          ) : null}

          {section === 'users' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    value={userSearch}
                    onChange={(e) => {
                      setUserSearch(e.target.value);
                      setUserPage(1);
                    }}
                    placeholder="Search name, email, mobile..."
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <select
                  value={userStatusFilter}
                  onChange={(e) => {
                    setUserStatusFilter(e.target.value);
                    setUserPage(1);
                  }}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">All Statuses</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                </select>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800">
                    <tr>
                      <th className="px-3 py-2">User</th>
                      <th className="px-3 py-2">Role</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Groups / Sessions</th>
                      <th className="px-3 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="px-3 py-2">
                          <div className="font-semibold">{u.fullName}</div>
                          <div className="text-[11px] text-slate-500">{u.email ?? u.mobileNumber}</div>
                        </td>
                        <td className="px-3 py-2">
                          <Badge tone={u.platformRole === 'PLATFORM_ADMIN' ? 'brand' : 'neutral'}>
                            {u.platformRole === 'PLATFORM_ADMIN' ? u.adminRole ?? 'SUPER_ADMIN' : 'USER'}
                          </Badge>
                        </td>
                        <td className="px-3 py-2">
                          <Badge tone={u.status === 'ACTIVE' ? 'receivable' : 'owed'}>{u.status}</Badge>
                        </td>
                        <td className="px-3 py-2 text-slate-500">
                          {u._count?.groupMemberships ?? 0} groups · {u._count?.sessions ?? 0} sessions
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                const next = u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
                                void apiFetch(`/admin/users/${u.id}/status`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ status: next }),
                                })
                                  .then(() => {
                                    showToast(`User ${u.fullName} marked ${next}`);
                                    void loadSectionData();
                                  })
                                  .catch((e) => showToast(e.message));
                              }}
                            >
                              {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                            </Button>
                            <select
                              aria-label="Assign admin role"
                              defaultValue={u.platformRole === 'PLATFORM_ADMIN' ? u.adminRole ?? 'SUPER_ADMIN' : 'NONE'}
                              onChange={(e) => {
                                const val = e.target.value;
                                const payload =
                                  val === 'NONE'
                                    ? { platformRole: 'USER', adminRole: null }
                                    : { platformRole: 'PLATFORM_ADMIN', adminRole: val };
                                void apiFetch(`/admin/users/${u.id}/role`, {
                                  method: 'PATCH',
                                  body: JSON.stringify(payload),
                                })
                                  .then(() => {
                                    showToast(`Updated role for ${u.fullName}`);
                                    void loadSectionData();
                                  })
                                  .catch((err) => showToast(err.message));
                              }}
                              className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                            >
                              <option value="NONE">Standard User</option>
                              <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                              <option value="SYSTEM_ADMIN">SYSTEM_ADMIN</option>
                              <option value="SUPPORT_ADMIN">SUPPORT_ADMIN</option>
                              <option value="FINANCE_AUDITOR">FINANCE_AUDITOR</option>
                              <option value="MODERATOR">MODERATOR</option>
                            </select>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Total users: {userTotal}</span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={userPage <= 1}
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                  >
                    Prev
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={userPage * 15 >= userTotal}
                    onClick={() => setUserPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {section === 'groups' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  value={groupSearch}
                  onChange={(e) => setGroupSearch(e.target.value)}
                  placeholder="Search group name..."
                  className="w-full max-w-xs rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {groups.map((g) => (
                  <Card key={g.id} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold">{g.name}</p>
                        <p className="text-[11px] text-slate-500">
                          Owner: {g.owner.fullName} · {g.type} · {g.currency}
                        </p>
                      </div>
                      <Badge tone={g.isArchived ? 'pending' : 'receivable'}>
                        {g.isArchived ? 'Archived' : 'Active'}
                      </Badge>
                    </div>
                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                      {g._count.members} members · {g._count.expenses} expenses · {g._count.settlements} settlements
                    </p>
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          void apiFetch(`/admin/groups/${g.id}/archive`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isArchived: !g.isArchived }),
                          })
                            .then(() => {
                              showToast(g.isArchived ? 'Group restored' : 'Group archived');
                              void loadSectionData();
                            })
                            .catch((err) => showToast(err.message));
                        }}
                      >
                        <Archive className="mr-1 h-3.5 w-3.5" />
                        {g.isArchived ? 'Restore' : 'Archive'}
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          ) : null}

          {section === 'invitations' ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800">
                  <tr>
                    <th className="px-3 py-2">Masked Prefix</th>
                    <th className="px-3 py-2">Group</th>
                    <th className="px-3 py-2">Usage</th>
                    <th className="px-3 py-2">Expires</th>
                    <th className="px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-3 py-2 font-mono">{inv.codePrefix}••••</td>
                      <td className="px-3 py-2">{inv.group.name}</td>
                      <td className="px-3 py-2">
                        {inv.usedCount} / {inv.maxUses}
                      </td>
                      <td className="px-3 py-2">{formatIst(inv.expiresAt)}</td>
                      <td className="px-3 py-2">
                        {inv.revokedAt ? (
                          <Badge tone="owed">Revoked</Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              void apiFetch(`/admin/invitations/${inv.id}/revoke`, { method: 'POST' })
                                .then(() => {
                                  showToast('Invitation revoked');
                                  void loadSectionData();
                                })
                                .catch((err) => showToast(err.message));
                            }}
                          >
                            Revoke
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {section === 'analytics' && analytics ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {(['1h', '24h', '7d', '30d', '90d'] as const).map((r) => (
                    <Button
                      key={r}
                      size="sm"
                      variant={analyticsRange === r ? 'primary' : 'secondary'}
                      onClick={() => setAnalyticsRange(r)}
                    >
                      {r}
                    </Button>
                  ))}
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    downloadCsv(
                      `pymet-analytics-${analyticsRange}.csv`,
                      ['Date', 'New Users', 'Expenses'],
                      analytics.dailySeries.map((d) => [d.date, d.users, d.expenses]),
                    )
                  }
                >
                  <Download className="mr-1 h-3.5 w-3.5" /> Export CSV
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Registrations</p>
                  <p className="text-xl font-bold">{analytics.registrations}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Groups Created</p>
                  <p className="text-xl font-bold">{analytics.groupsCreated}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Expenses</p>
                  <p className="text-xl font-bold">{analytics.expensesCreated}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Settlements</p>
                  <p className="text-xl font-bold">{analytics.settlementsCreated}</p>
                </Card>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <Card className="p-4">
                  <h3 className="mb-2 text-xs font-semibold">Currency Distribution</h3>
                  <div className="space-y-2 text-xs">
                    {analytics.currencyBreakdown.map((c) => (
                      <div key={c.currency} className="flex justify-between">
                        <span>{c.currency} ({c.count} groups)</span>
                        <span className="font-semibold">{formatMoneyMinor(c.totalMinor, c.currency)}</span>
                      </div>
                    ))}
                  </div>
                </Card>
                <Card className="p-4">
                  <h3 className="mb-2 text-xs font-semibold">Top Expense Categories</h3>
                  <div className="space-y-2 text-xs">
                    {analytics.categoryBreakdown.map((cat) => (
                      <div key={cat.category} className="flex justify-between">
                        <span>{cat.category}</span>
                        <span className="font-semibold">{cat.count}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            </div>
          ) : null}

          {section === 'monitoring' && summary ? (
            <div className="grid gap-3 md:grid-cols-2">
              <Card className="p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold">
                  <Cpu className="h-4 w-4 text-brand-600" /> Host CPU & Memory
                </div>
                <p>Model: {summary.system.cpuModel} ({summary.system.cpuCores} cores)</p>
                <p>1m Load Average: {summary.system.loadAverage1m}</p>
                <p>
                  RAM: {summary.system.usedRamMb} MB / {summary.system.totalRamMb} MB ({summary.system.ramUsedPercent}%)
                </p>
                <p>Node Heap: {summary.system.nodeHeapUsedMb} MB</p>
                {summary.system.diskTotalGb != null ? (
                  <p>
                    Disk Free: {summary.system.diskFreeGb} GB / {summary.system.diskTotalGb} GB
                  </p>
                ) : null}
              </Card>
              <Card className="p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold">
                  <Activity className="h-4 w-4 text-brand-600" /> API & Database Latency
                </div>
                <p>Uptime: {Math.floor(summary.uptimeSeconds / 60)} min</p>
                <p>Total HTTP Requests: {summary.traffic.totalRequests}</p>
                <p>Requests / Min: {summary.traffic.requestsLastMinute}</p>
                <p>Avg HTTP Latency: {summary.traffic.avgLatencyMs} ms</p>
                <p>HTTP 4xx: {summary.traffic.error4xxCount} · HTTP 5xx: {summary.traffic.error5xxCount}</p>
                <p>PostgreSQL Query Latency: {summary.dbLatencyMs} ms</p>
              </Card>
            </div>
          ) : null}

          {(section === 'database' || section === 'backups') && dbInfo ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Status: <Badge tone="receivable">{dbInfo.status}</Badge> · Size:{' '}
                  <strong>{formatBytes(dbInfo.databaseSizeBytes)}</strong> · Connections:{' '}
                  <strong>
                    {dbInfo.activeConnections}/{dbInfo.maxConnections}
                  </strong>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    void apiFetch('/admin/backups', { method: 'POST' })
                      .then(() => {
                        showToast('Logical JSON backup snapshot created');
                        void loadSectionData();
                      })
                      .catch((err) => showToast(err.message));
                  }}
                >
                  Create Verified Snapshot
                </Button>
              </div>

              {section === 'database' ? (
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800">
                      <tr>
                        <th className="px-3 py-2">Table</th>
                        <th className="px-3 py-2">Est. Rows</th>
                        <th className="px-3 py-2">Size</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {dbInfo.tables.map((tb) => (
                        <tr key={tb.tableName}>
                          <td className="px-3 py-2 font-mono">{tb.tableName}</td>
                          <td className="px-3 py-2">{tb.rowEstimate}</td>
                          <td className="px-3 py-2">{formatBytes(tb.totalBytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="space-y-2">
                  {dbInfo.backups.map((b) => (
                    <Card key={b.id} className="p-3 text-xs flex flex-wrap justify-between gap-2">
                      <div>
                        <p className="font-semibold">{b.fileName}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          SHA-256: {b.checksumSha256.slice(0, 20)}...
                        </p>
                      </div>
                      <div className="text-right">
                        <Badge tone="receivable">{b.status}</Badge>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {formatBytes(b.sizeBytes)} · {formatIst(b.createdAt)}
                        </p>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {section === 'email-settings' ? (
            <div className="space-y-4">
              <Card className="p-4">
                <h3 className="mb-3 text-sm font-bold">SMTP Server Configuration</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void apiFetch('/admin/smtp', {
                      method: 'PUT',
                      body: JSON.stringify({
                        host: smtpHost,
                        port: smtpPort,
                        user: smtpUser,
                        pass: smtpPass,
                        from: smtpFrom,
                      }),
                    })
                      .then(() => {
                        setSmtpPass('');
                        showToast('SMTP settings saved securely');
                      })
                      .catch((err) => showToast(err.message));
                  }}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  <input
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="SMTP Host"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(e.target.value)}
                    placeholder="SMTP Port"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    value={smtpUser}
                    onChange={(e) => setSmtpUser(e.target.value)}
                    placeholder="SMTP Username"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    type="password"
                    value={smtpPass}
                    onChange={(e) => setSmtpPass(e.target.value)}
                    placeholder="App Password (leave blank to keep existing)"
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    value={smtpFrom}
                    onChange={(e) => setSmtpFrom(e.target.value)}
                    placeholder="Sender From Email"
                    className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <div className="sm:col-span-2 flex flex-wrap gap-2">
                    <Button type="submit" size="sm">
                      Save SMTP
                    </Button>
                    <input
                      value={testEmail}
                      onChange={(e) => setTestEmail(e.target.value)}
                      placeholder="Test recipient email"
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        void apiFetch('/admin/smtp/test', {
                          method: 'POST',
                          body: JSON.stringify({ to: testEmail }),
                        })
                          .then(() => {
                            showToast('Test email queued/sent');
                            void loadSectionData();
                          })
                          .catch((err) => showToast(err.message));
                      }}
                    >
                      Send Test Email
                    </Button>
                  </div>
                </form>
              </Card>

              <Card className="p-4">
                <h3 className="mb-2 text-xs font-semibold">Recent Email Delivery Logs</h3>
                <div className="space-y-1.5 text-xs">
                  {emailLogs.map((l) => (
                    <div key={l.id} className="flex items-center justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
                      <span>
                        <strong>{l.recipient}</strong> · {l.subject}
                      </span>
                      <Badge tone={l.status === 'SENT' ? 'receivable' : 'owed'}>{l.status}</Badge>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          ) : null}

          {section === 'security' && secInfo ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Failed Logins (24h)</p>
                  <p className="text-xl font-bold text-danger-600">{secInfo.failedLogins24h}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Lockouts (24h)</p>
                  <p className="text-xl font-bold">{secInfo.lockouts24h}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Rate Limits (24h)</p>
                  <p className="text-xl font-bold">{secInfo.rateLimits24h}</p>
                </Card>
              </div>
              <Card className="p-4">
                <h3 className="mb-2 text-xs font-semibold">Recent Security Events</h3>
                <div className="space-y-2 text-xs">
                  {secInfo.recentEvents.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between border-b border-slate-100 py-1.5 dark:border-slate-800">
                      <div>
                        <span className="font-semibold">{ev.eventType}</span>{' '}
                        <span className="text-slate-500">({ev.ipAddress ?? 'unknown IP'})</span>
                      </div>
                      <span className="text-[11px] text-slate-500">{formatIst(ev.createdAt)}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          ) : null}

          {section === 'financial-monitoring' && finInfo ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
                Read-Only Ledger Monitor: Administrators cannot silently edit or delete user financial entries.
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Recorded Expenses</p>
                  <p className="text-xl font-bold">{finInfo.totals.expensesCount}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Pending Settlements</p>
                  <p className="text-xl font-bold">{finInfo.totals.pendingSettlements}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[11px] text-slate-500">Approved Settlements</p>
                  <p className="text-xl font-bold">{finInfo.totals.approvedSettlements}</p>
                </Card>
              </div>
              <Card className="p-4">
                <h3 className="mb-2 text-xs font-semibold">Group Financial Activity</h3>
                <div className="space-y-2 text-xs">
                  {finInfo.topGroups.map((g) => (
                    <div key={g.id} className="flex justify-between">
                      <span>{g.name} ({g.expenseCount} expenses)</span>
                      <span className="font-semibold">{formatMoneyMinor(g.totalMinor, g.currency)}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          ) : null}

          {section === 'notifications' ? (
            <div className="space-y-4">
              <Card className="p-4">
                <h3 className="mb-2 text-xs font-semibold">Publish Bilingual System Announcement</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void apiFetch('/admin/announcements', {
                      method: 'POST',
                      body: JSON.stringify(annForm),
                    })
                      .then(() => {
                        setAnnForm({ titleEn: '', titleBn: '', bodyEn: '', bodyBn: '' });
                        showToast('Announcement published');
                        void loadSectionData();
                      })
                      .catch((err) => showToast(err.message));
                  }}
                  className="grid gap-2 sm:grid-cols-2"
                >
                  <input
                    value={annForm.titleEn}
                    onChange={(e) => setAnnForm({ ...annForm, titleEn: e.target.value })}
                    placeholder="Title (English)"
                    required
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <input
                    value={annForm.titleBn}
                    onChange={(e) => setAnnForm({ ...annForm, titleBn: e.target.value })}
                    placeholder="Title (Bengali)"
                    required
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <textarea
                    value={annForm.bodyEn}
                    onChange={(e) => setAnnForm({ ...annForm, bodyEn: e.target.value })}
                    placeholder="Message (English)"
                    required
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <textarea
                    value={annForm.bodyBn}
                    onChange={(e) => setAnnForm({ ...annForm, bodyBn: e.target.value })}
                    placeholder="Message (Bengali)"
                    required
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm">
                      Broadcast Announcement
                    </Button>
                  </div>
                </form>
              </Card>
              <div className="space-y-2">
                {announcements.map((a) => (
                  <Card key={a.id} className="p-3 text-xs">
                    <div className="flex justify-between">
                      <strong>{a.titleEn} / {a.titleBn}</strong>
                      <span className="text-[11px] text-slate-500">{formatIst(a.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-300">{a.bodyEn}</p>
                  </Card>
                ))}
              </div>
            </div>
          ) : null}

          {section === 'audit-logs' ? (
            <div className="space-y-3">
              <div className="flex justify-end">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    downloadCsv(
                      'pymet-audit-logs.csv',
                      ['Timestamp', 'Actor', 'Action', 'Target'],
                      auditLogs.map((l) => [
                        l.createdAt,
                        l.actor.fullName,
                        l.action,
                        `${l.targetType ?? ''}:${l.targetId ?? ''}`,
                      ]),
                    )
                  }
                >
                  <Download className="mr-1 h-3.5 w-3.5" /> Export Audit CSV
                </Button>
              </div>
              <div className="space-y-1.5 text-xs">
                {auditLogs.map((l) => (
                  <Card key={l.id} className="p-3 flex flex-wrap justify-between gap-2">
                    <div>
                      <span className="font-semibold">{l.action}</span> ·{' '}
                      <span className="text-slate-500">{l.actor.fullName}</span>
                    </div>
                    <span className="text-[11px] text-slate-500">{formatIst(l.createdAt)}</span>
                  </Card>
                ))}
              </div>
            </div>
          ) : null}

          {section === 'settings' ? (
            <Card className="p-4 space-y-3 text-xs">
              <h3 className="text-sm font-bold">Global Application Settings (Requires Re-Auth)</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {['appName', 'defaultCurrency', 'defaultLanguage', 'maintenanceMode'].map((key) => (
                  <label key={key} className="block space-y-1">
                    <span className="font-semibold">{key}</span>
                    <input
                      value={String(globalSettings[key] ?? '')}
                      onChange={(e) =>
                        setGlobalSettings((prev) => ({
                          ...prev,
                          [key]: key === 'maintenanceMode' ? e.target.value === 'true' : e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </label>
                ))}
              </div>
              <Button
                size="sm"
                onClick={() => {
                  void apiFetch('/admin/settings', {
                    method: 'PUT',
                    body: JSON.stringify({ settings: globalSettings }),
                  })
                    .then(() => showToast('Global settings updated'))
                    .catch((err) => showToast(err.message));
                }}
              >
                Save Global Configuration
              </Button>
            </Card>
          ) : null}

          {section === 'system' && summary ? (
            <Card className="p-4 space-y-2 text-xs">
              <h3 className="text-sm font-bold">Runtime & Environment</h3>
              <p>Environment: {summary.nodeEnv}</p>
              <p>OS: {summary.system.platform} ({summary.system.arch})</p>
              <p>Server Time (IST): {formatIst(summary.serverTimeIst)}</p>
              <p>Uptime: {summary.uptimeSeconds} seconds</p>
            </Card>
          ) : null}
        </main>
      </div>

      {/* Re-auth Modal */}
      {reauthOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <Card className="w-full max-w-sm p-5">
            <h3 className="text-sm font-bold">Recent Re-Authentication Required</h3>
            <p className="mt-1 text-xs text-slate-500">
              Confirm your password (and TOTP if enabled) for privileged actions.
            </p>
            <form onSubmit={handleReauth} className="mt-3 space-y-3">
              <input
                type="password"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="Account password"
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                value={reauthTotp}
                onChange={(e) => setReauthTotp(e.target.value)}
                placeholder="6-digit TOTP (if MFA enabled)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => setReauthOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Verify
                </Button>
              </div>
            </form>
          </Card>
        </div>
      ) : null}

      {/* MFA Setup Modal */}
      {mfaOpen && mfaSecret ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <Card className="w-full max-w-sm p-5">
            <h3 className="text-sm font-bold">Enable Super Admin TOTP MFA</h3>
            <p className="mt-1 text-xs text-slate-500">
              Add this Base32 secret to Google Authenticator or Authy, then enter the 6-digit code:
            </p>
            <div className="mt-2 rounded-lg bg-slate-100 p-2 font-mono text-xs select-all dark:bg-slate-800">
              {mfaSecret}
            </div>
            <form onSubmit={handleEnableMfa} className="mt-3 space-y-3">
              <input
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="6-digit TOTP code"
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => setMfaOpen(false)}>
                  Close
                </Button>
                <Button type="submit" size="sm">
                  Enable MFA
                </Button>
              </div>
            </form>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
