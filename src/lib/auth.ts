import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { v4 as uuidv4 } from 'uuid'
import crypto from 'crypto'

const JWT_SECRET = process.env.JWT_SECRET!
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD!

export type AdminRole =
  | 'super_admin'
  | 'content_manager'
  | 'department_admin'
  | 'voice_moderator'
  | 'support_admin'

export type AdminPermission =
  | 'overview:read'
  | 'academics:write'
  | 'materials:write'
  | 'agenda:write'
  | 'notifications:send'
  | 'ads:write'
  | 'help:manage'
  | 'voice:moderate'
  | 'polls:manage'
  | 'devices:manage'
  | 'storage:manage'
  | 'audit:read'
  | 'settings:write'

const ROLE_PERMISSIONS: Record<AdminRole, readonly AdminPermission[]> = {
  super_admin: [
    'overview:read',
    'academics:write',
    'materials:write',
    'agenda:write',
    'notifications:send',
    'ads:write',
    'help:manage',
    'voice:moderate',
    'polls:manage',
    'devices:manage',
    'storage:manage',
    'audit:read',
    'settings:write',
  ],
  content_manager: ['overview:read', 'academics:write', 'materials:write', 'agenda:write', 'storage:manage'],
  department_admin: ['overview:read', 'materials:write', 'agenda:write', 'notifications:send'],
  voice_moderator: ['overview:read', 'voice:moderate', 'polls:manage', 'devices:manage'],
  support_admin: ['overview:read', 'help:manage', 'notifications:send'],
}

export interface AdminSession {
  role: AdminRole
  actor: string
}

// ─── ADMIN AUTH ────────────────────────────────────────────────────
export async function verifyAdminPassword(password: string): Promise<boolean> {
  if (!password || !ADMIN_PASSWORD) return false
  // Support bcrypt hashes ($2a$/$2b$/$2y$) directly in ADMIN_PASSWORD
  if (/^\$2[aby]\$\d{2}\$/.test(ADMIN_PASSWORD)) {
    try {
      return await bcrypt.compare(password, ADMIN_PASSWORD)
    } catch {
      return false
    }
  }
  // Constant-time SHA-256 digest comparison prevents timing side-channels
  const a = crypto.createHash('sha256').update(password).digest()
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest()
  return crypto.timingSafeEqual(a, b)
}

export function signAdminToken(role: AdminRole = 'super_admin', actor = 'primary-admin'): string {
  return jwt.sign({ role, actor }, JWT_SECRET, {
    expiresIn: '2h',
  })
}

export function getAdminSession(token: string): AdminSession | null {
  if (!token) return null
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { role?: string; actor?: string }
    if (!decoded?.role) return null
    // Backward compatibility with legacy tokens carrying { role: 'admin' }
    const role: AdminRole =
      decoded.role === 'admin'
        ? 'super_admin'
        : decoded.role in ROLE_PERMISSIONS
        ? (decoded.role as AdminRole)
        : (null as unknown as AdminRole)
    if (!role) return null
    return {
      role,
      actor: typeof decoded.actor === 'string' && decoded.actor ? decoded.actor : 'primary-admin',
    }
  } catch {
    return null
  }
}

export function verifyAdminToken(token: string): boolean {
  return Boolean(getAdminSession(token))
}

export function hasAdminPermission(session: AdminSession | null, permission: AdminPermission): boolean {
  if (!session) return false
  return ROLE_PERMISSIONS[session.role]?.includes(permission) ?? false
}

// ─── DOWNLOAD TOKENS ───────────────────────────────────────────────
export interface DownloadTokenPayload {
  fileId: string
  sessionId: string
  nonce: string
  iat: number
  exp: number
}

export function signDownloadToken(fileId: string, sessionId: string): string {
  const nonce = uuidv4()
  return jwt.sign({ fileId, sessionId, nonce }, JWT_SECRET, {
    expiresIn: '60s',
  })
}

export function verifyDownloadToken(token: string): DownloadTokenPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as DownloadTokenPayload
    return decoded
  } catch {
    return null
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

// ─── SESSION TOKENS ────────────────────────────────────────────────
export function generateSessionId(ip: string): string {
  const raw = `${ip}`
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32)
}
