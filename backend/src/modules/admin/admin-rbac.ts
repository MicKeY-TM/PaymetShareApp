import { AdminRole } from '@prisma/client';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from 'node:crypto';

export type AdminPermission =
  | 'users.read'
  | 'users.update'
  | 'users.suspend'
  | 'groups.read'
  | 'groups.manage'
  | 'invitations.manage'
  | 'analytics.read'
  | 'monitoring.read'
  | 'database.backup'
  | 'database.restore'
  | 'email.configure'
  | 'security.manage'
  | 'settings.update'
  | 'audit.read'
  | 'announcements.manage'
  | 'roles.assign';

const ALL_PERMISSIONS: AdminPermission[] = [
  'users.read',
  'users.update',
  'users.suspend',
  'groups.read',
  'groups.manage',
  'invitations.manage',
  'analytics.read',
  'monitoring.read',
  'database.backup',
  'database.restore',
  'email.configure',
  'security.manage',
  'settings.update',
  'audit.read',
  'announcements.manage',
  'roles.assign',
];

export const ADMIN_ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  SUPER_ADMIN: ALL_PERMISSIONS,
  SYSTEM_ADMIN: [
    'users.read',
    'groups.read',
    'analytics.read',
    'monitoring.read',
    'database.backup',
    'email.configure',
    'security.manage',
    'settings.update',
    'audit.read',
    'announcements.manage',
  ],
  SUPPORT_ADMIN: [
    'users.read',
    'users.update',
    'users.suspend',
    'groups.read',
    'invitations.manage',
    'audit.read',
  ],
  FINANCE_AUDITOR: ['users.read', 'groups.read', 'analytics.read', 'audit.read'],
  MODERATOR: ['users.read', 'users.suspend', 'groups.read', 'groups.manage', 'audit.read'],
};

export function hasAdminPermission(role: AdminRole | null | undefined, perm: AdminPermission): boolean {
  if (!role) return false;
  return ADMIN_ROLE_PERMISSIONS[role]?.includes(perm) ?? false;
}

// RFC 6238 TOTP (Base32 secret + 30s time step) using Node built-in crypto
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(bytes = 20): string {
  const buf = randomBytes(bytes);
  let out = '';
  let bits = 0;
  let value = 0;
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function base32Decode(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function verifyTotp(secret: string, code: string, windowSteps = 1): boolean {
  if (!/^[0-9]{6}$/.test(code.trim())) return false;
  const key = base32Decode(secret);
  const currentStep = Math.floor(Date.now() / 1000 / 30);

  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const step = currentStep + offset;
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(step));
    const hmac = createHmac('sha1', key).update(msg).digest();
    const pos = hmac[hmac.length - 1] & 0x0f;
    const bin =
      ((hmac[pos] & 0x7f) << 24) |
      ((hmac[pos + 1] & 0xff) << 16) |
      ((hmac[pos + 2] & 0xff) << 8) |
      (hmac[pos + 3] & 0xff);
    const otp = String(bin % 1_000_000).padStart(6, '0');
    if (otp === code.trim()) return true;
  }
  return false;
}

// AES-256-GCM encrypted HttpOnly admin session cookie helpers
export const ADMIN_COOKIE_NAME = 'pymet_admin_session';

export interface AdminCookiePayload {
  userId: string;
  sessionId: string;
  exp: number;
}

function getAdminCookieKey(): Buffer {
  const secret =
    process.env.ADMIN_COOKIE_SECRET ||
    process.env.JWT_ACCESS_SECRET ||
    'pymet-dev-fallback-admin-cookie-secret';
  return createHash('sha256').update(secret).digest();
}

export function encryptAdminSessionCookie(payload: AdminCookiePayload): string {
  const key = getAdminCookieKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptAdminSessionCookie(token: string | undefined): AdminCookiePayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const authTag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(dataB64, 'base64url');
    if (iv.length !== 12 || authTag.length !== 16) return null;
    const decipher = createDecipheriv('aes-256-gcm', getAdminCookieKey(), iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as AdminCookiePayload;
    if (!parsed.userId || !parsed.sessionId || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
