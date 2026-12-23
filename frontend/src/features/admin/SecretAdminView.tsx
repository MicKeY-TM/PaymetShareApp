import { Activity, Cpu, HardDrive, Mail, RefreshCw, Shield, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { apiFetch } from '../../lib/api';
import { formatIst } from '../../lib/sound';
import type { UserProfile } from '../auth/AuthView';

interface SystemSummary {
  nodeEnv: string;
  serverTimeIst: string;
  uptimeSeconds: number;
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
  };
  traffic: {
    totalRequests: number;
    requestsLastMinute: number;
    error5xxCount: number;
  };
  counts: {
    userCount: number;
    groupCount: number;
    expenseCount: number;
    settlementCount: number;
    activeSessions: number;
  };
}

interface AdminUserRow {
  id: string;
  email: string | null;
  mobileNumber: string | null;
  fullName: string;
  platformRole: string;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  _count: { sessions: number };
}

interface AuditLogRow {
  id: string;
  action: string;
  targetType: string;
  createdAt: string;
  actor: { fullName: string; email: string | null } | null;
}

export function SecretAdminView({
  user,
  onUnlocked,
}: {
  user: UserProfile;
  onUnlocked: () => void;
}) {
  const [passcode, setPasscode] = useState('');
  const [system, setSystem] = useState<SystemSummary | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('587');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFrom, setSmtpFrom] = useState('');
  const [smtpPassConfigured, setSmtpPassConfigured] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState(user.email ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const isAdmin = user.platformRole === 'PLATFORM_ADMIN';

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [sys, usr, smtp, audit] = await Promise.all([
        apiFetch<SystemSummary>('/admin/system'),
        apiFetch<AdminUserRow[]>('/admin/users'),
        apiFetch<{
          SMTP_HOST: string;
          SMTP_PORT: string;
          SMTP_USER: string;
          SMTP_PASS_CONFIGURED: boolean;
          SMTP_FROM: string;
        }>('/admin/smtp'),
        apiFetch<AuditLogRow[]>('/admin/audit-logs?limit=30'),
      ]);
      setSystem(sys);
      setUsers(usr);
      setLogs(audit);
      setSmtpHost(smtp.SMTP_HOST);
      setSmtpPort(smtp.SMTP_PORT);
      setSmtpUser(smtp.SMTP_USER);
      setSmtpPassConfigured(smtp.SMTP_PASS_CONFIGURED);
      setSmtpFrom(smtp.SMTP_FROM);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load admin metrics');
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadAll();
    if (!isAdmin) return;
    const timer = setInterval(() => void loadAll(), 10000);
    return () => clearInterval(timer);
  }, [isAdmin, loadAll]);

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await apiFetch('/admin/unlock', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setPasscode('');
      onUnlocked();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Invalid passcode');
    }
  }

  async function handleSaveSmtp(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    try {
      await apiFetch('/admin/smtp', {
        method: 'PUT',
        body: JSON.stringify({
          SMTP_HOST: smtpHost,
          SMTP_PORT: smtpPort,
          SMTP_USER: smtpUser,
          ...(smtpPass ? { SMTP_PASS: smtpPass } : {}),
          SMTP_FROM: smtpFrom,
        }),
      });
      setSmtpPass('');
      setMsg('SMTP configuration updated in database.');
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to save SMTP settings');
    }
  }

  async function handleTestEmail() {
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<{ sent: boolean; message: string }>('/admin/smtp/test', {
        method: 'POST',
        body: JSON.stringify({ toEmail: testEmailTo }),
      });
      if (res.sent) setMsg(res.message);
      else setErr(res.message);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Test email failed');
    }
  }

  if (!isAdmin) {
    return (
      <Card className="mx-auto max-w-md">
        <div className="mb-3 flex items-center gap-2">
          <Shield className="h-5 w-5 text-brand-600" />
          <h2 className="text-base font-bold">Restricted Control Panel</h2>
        </div>
        <p className="mb-4 text-xs text-slate-500">
          Enter your `ADMIN_PANEL_PASSCODE` from `.env` to unlock server monitoring & controls.
        </p>
        {err ? <p className="mb-3 text-xs text-owed-600">{err}</p> : null}
        <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
          <input
            type="password"
            required
            placeholder="Admin Passcode"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <Button type="submit" className="w-full">
            Unlock Control Panel
          </Button>
        </form>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone="brand">Secret Control Panel</Badge>
            <Badge tone="receivable">IST: {system?.serverTimeIst ?? '...'}</Badge>
          </div>
          <h2 className="mt-1 text-lg font-bold">System Monitoring & Configuration</h2>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void loadAll()}>
          <RefreshCw className="h-4 w-4" /> Refresh Now
        </Button>
      </Card>

      {err ? (
        <div className="rounded-xl border border-rose-200 bg-owed-50 px-4 py-2 text-xs text-owed-700">
          {err}
        </div>
      ) : null}
      {msg ? (
        <div className="rounded-xl border border-emerald-200 bg-receivable-50 px-4 py-2 text-xs text-receivable-700">
          {msg}
        </div>
      ) : null}

      {/* CPU, RAM & Traffic */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Cpu className="h-4 w-4 text-brand-600" /> CPU & Load
          </div>
          <p className="mt-1 text-xl font-bold">
            {system?.system.cpuCores ?? 0} Cores · Load {system?.system.loadAverage1m ?? 0}
          </p>
          <p className="truncate text-[11px] text-slate-500">
            {system?.system.arch} · {system?.system.cpuModel}
          </p>
        </Card>

        <Card>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <HardDrive className="h-4 w-4 text-brand-600" /> RAM Usage
          </div>
          <p className="mt-1 text-xl font-bold">
            {system?.system.usedRamMb ?? 0} / {system?.system.totalRamMb ?? 0} MB (
            {system?.system.ramUsedPercent ?? 0}%)
          </p>
          <p className="text-[11px] text-slate-500">
            Node Heap: {system?.system.nodeHeapUsedMb ?? 0} MB · Uptime: {system?.uptimeSeconds ?? 0}s
          </p>
        </Card>

        <Card>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Activity className="h-4 w-4 text-brand-600" /> HTTP Traffic
          </div>
          <p className="mt-1 text-xl font-bold">
            {system?.traffic.requestsLastMinute ?? 0} req/min
          </p>
          <p className="text-[11px] text-slate-500">
            Total: {system?.traffic.totalRequests ?? 0} · 5xx Errors:{' '}
            {system?.traffic.error5xxCount ?? 0}
          </p>
        </Card>

        <Card>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            <Users className="h-4 w-4 text-brand-600" /> Database Counts
          </div>
          <p className="mt-1 text-xl font-bold">
            {system?.counts.userCount ?? 0} Users · {system?.counts.groupCount ?? 0} Groups
          </p>
          <p className="text-[11px] text-slate-500">
            {system?.counts.expenseCount ?? 0} Expenses · {system?.counts.activeSessions ?? 0}{' '}
            Active Sessions
          </p>
        </Card>
      </div>

      {/* SMTP / Mail Configuration */}
      <Card>
        <div className="mb-3 flex items-center gap-2">
          <Mail className="h-4 w-4 text-brand-600" />
          <h3 className="text-sm font-bold">SMTP Mail & Key Settings</h3>
          {smtpPassConfigured ? <Badge tone="receivable">Password Saved</Badge> : null}
        </div>
        <form onSubmit={(e) => void handleSaveSmtp(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="text"
            placeholder="SMTP Host (e.g. smtp.gmail.com)"
            value={smtpHost}
            onChange={(e) => setSmtpHost(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            type="text"
            placeholder="Port (587)"
            value={smtpPort}
            onChange={(e) => setSmtpPort(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            type="text"
            placeholder="SMTP User / Email"
            value={smtpUser}
            onChange={(e) => setSmtpUser(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            type="password"
            placeholder={smtpPassConfigured ? 'New SMTP App Password (leave blank to keep)' : 'SMTP App Password'}
            value={smtpPass}
            onChange={(e) => setSmtpPass(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            type="text"
            placeholder="SMTP From (PymetSharing <you@gmail.com>)"
            value={smtpFrom}
            onChange={(e) => setSmtpFrom(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm sm:col-span-2 dark:border-slate-700 dark:bg-slate-800"
          />
          <Button type="submit" className="sm:col-span-3">
            Save SMTP Settings
          </Button>
        </form>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <input
            type="email"
            placeholder="Test recipient email"
            value={testEmailTo}
            onChange={(e) => setTestEmailTo(e.target.value)}
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <Button size="sm" variant="secondary" onClick={() => void handleTestEmail()}>
            Send Test Email
          </Button>
        </div>
      </Card>

      {/* User Management */}
      <Card>
        <h3 className="mb-3 text-sm font-bold">User Management ({users.length})</h3>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {users.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
              <div>
                <p className="font-semibold">
                  {u.fullName} ({u.email ?? u.mobileNumber}) <Badge tone="neutral">{u.status}</Badge>
                </p>
                <p className="text-slate-500">
                  Sessions: {u._count.sessions} · Last login:{' '}
                  {u.lastLoginAt ? formatIst(u.lastLoginAt) : 'Never'}
                </p>
              </div>
              <div className="flex gap-1.5">
                {u.status !== 'ACTIVE' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void apiFetch(`/admin/users/${u.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: 'ACTIVE' }),
                      }).then(() => loadAll())
                    }
                  >
                    Activate
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() =>
                      void apiFetch(`/admin/users/${u.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: 'SUSPENDED' }),
                      }).then(() => loadAll())
                    }
                  >
                    Suspend
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Security Audit Logs */}
      <Card>
        <h3 className="mb-3 text-sm font-bold">Security Audit Logs (IST)</h3>
        <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
          {logs.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <strong>{l.action}</strong> ({l.targetType}) by{' '}
                {l.actor?.fullName ?? 'System'}
              </span>
              <span className="text-slate-500">{formatIst(l.createdAt)}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
