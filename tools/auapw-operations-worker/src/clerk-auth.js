import { fail } from './data.js';

function decode(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
}

const decoder = new TextDecoder();
const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

export async function clerkSession(env, request) {
  const denied = { data: { authMode: 'clerk' } };
  const authorization = request.headers.get('authorization') || '';
  if (authorization.length > 16384) return denied;
  const jwt = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/i.exec(authorization);
  if (!jwt || !env.CLERK_ISSUER || !env.CLERK_AUTHORIZED_PARTIES || !env.CLERK_JWT_KEY || !env.CLERK_STAFF_IDS) return denied;

  let key, staffIds;
  try {
    const pem = env.CLERK_JWT_KEY.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s/g, '');
    key = await crypto.subtle.importKey('spki', decode(pem), algorithm, false, ['verify']);
    staffIds = JSON.parse(env.CLERK_STAFF_IDS);
    if (!staffIds || typeof staffIds !== 'object' || Array.isArray(staffIds)) throw new Error();
  } catch {
    fail('Clerk staff authentication requires configuration.', 503);
  }

  let claims;
  try {
    const header = JSON.parse(decoder.decode(decode(jwt[1])));
    if (header.alg !== 'RS256' || header.crit) return denied;
    const signed = new TextEncoder().encode(jwt[1] + '.' + jwt[2]);
    if (!await crypto.subtle.verify(algorithm, key, decode(jwt[3]), signed)) return denied;
    claims = JSON.parse(decoder.decode(decode(jwt[2])));
  } catch {
    return denied;
  }

  const now = Date.now() / 1000;
  const origins = env.CLERK_AUTHORIZED_PARTIES.split(',').map(origin => origin.trim()).filter(Boolean);
  if (claims?.v !== 2 || claims.iss !== env.CLERK_ISSUER || !origins.includes(claims.azp)
      || !Number.isFinite(claims.exp) || claims.exp <= now || !Number.isFinite(claims.nbf) || claims.nbf > now
      || typeof claims.sid !== 'string' || !claims.sid.startsWith('sess_') || typeof claims.sub !== 'string'
      || !claims.sub.startsWith('user_') || claims.act || claims.sts === 'pending'
      || !Object.hasOwn(staffIds, claims.sub) || typeof staffIds[claims.sub] !== 'string') return denied;

  const row = await env.IDENTITY.prepare(`SELECT id, name, email, role, must_change_password, totp_enabled,
    (SELECT value FROM settings WHERE key='require_2fa_sales') AS sales_mfa
    FROM users WHERE id=? AND is_active=1 AND role IN ('sales','staff','manager','admin')
    AND id <> 'system' AND lower(email) <> 'break-glass@local'`).bind(staffIds[claims.sub]).first();
  if (!row) return denied;
  const { id, name, email, role } = row;
  const requiresMfa = Boolean(row.totp_enabled) || (role === 'sales' && row.sales_mfa === '1');
  if (requiresMfa && !(Number.isInteger(claims.fva?.[1]) && claims.fva[1] >= 0)) return denied;
  return { data: { authMode: 'clerk', user: { id, name, email, role, is_active: 1 },
    mustChangePassword: Boolean(row.must_change_password),
    mustEnrolTotp: requiresMfa && !row.totp_enabled } };
}
