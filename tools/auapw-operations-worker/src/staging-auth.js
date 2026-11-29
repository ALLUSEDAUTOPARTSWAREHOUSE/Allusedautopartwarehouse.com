// AUAPW staging auth adapter. Protocol and IDs recovered from deployed version 63.
// Authentication remains in the existing Worker, including throttling, TOTP,
// session expiry, password upgrades, and audit records. No credential storage here.
export const STAGING_ORIGIN = 'https://auapw-staging.jolly-poetry-b8b3.workers.dev';
export const AUTH_RPC = Object.freeze({
  session: '83369be4f05ebe916d0a6035c20f470a04fbe9079913d0e5ef226f0e4c027543',
  login: 'c9ff09fb61254dc405f83219dbf36b90d7f1b262c39e4af58b715041fb0a761c',
  totp: 'de294387dd482ddc5fe67c365d2bc9ac78678ed360e6c5b4dafbd4d8768611e0',
  key: '3050a933a5e471660d91569167a6578b99514430f140a996e7f6a3071183aacb',
  logout: 'dabefd48582477d60c47f5d7f77805627b11fdb3bbb1f166b2fd08c3ceaf0ec6',
});

const escapeString = (v) => v.replace(/[\\"\n\r\b\t\f<\u2028\u2029]/g, (c) => ({
  '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\b': '\\b',
  '\t': '\\t', '\f': '\\f', '<': '\\x3C', '\u2028': '\\u2028', '\u2029': '\\u2029',
}[c]));
const unescapeString = (v) => String(v).replace(/(\\\\|\\"|\\n|\\r|\\b|\\t|\\f|\\u2028|\\u2029|\\x3C)/g, (c) => ({
  '\\\\': '\\', '\\"': '"', '\\n': '\n', '\\r': '\r', '\\b': '\b',
  '\\t': '\t', '\\f': '\f', '\\x3C': '<', '\\u2028': '\u2028', '\\u2029': '\u2029',
}[c]));

// This deliberately supports only JSON-like auth data, not arbitrary RPC values.
export function encodeAuthPayload(value) {
  let nextId = 0;
  function node(v, depth = 0) {
    if (depth > 20) throw new Error('Auth payload nesting limit exceeded');
    if (v === null) return {t: 2, s: 0};
    if (v === undefined) return {t: 2, s: 1};
    if (typeof v === 'boolean') return {t: 2, s: v ? 2 : 3};
    if (typeof v === 'string') return {t: 1, s: escapeString(v)};
    if (typeof v === 'number' && Number.isFinite(v)) return {t: 0, s: v};
    const id = nextId++;
    if (Array.isArray(v)) return {t: 9, i: id, a: v.map((x) => node(x, depth + 1))};
    if (v && typeof v === 'object') {
      const keys = Object.keys(v);
      return {t: 10, i: id, p: {k: keys.map(escapeString), v: keys.map((k) => node(v[k], depth + 1))}};
    }
    throw new Error('Unsupported auth payload');
  }
  return {t: node(value), f: 63, m: []};
}

export function decodeAuthResponse(payload) {
  const refs = new Map();
  function node(n, depth = 0) {
    if (depth > 30 || !n || typeof n !== 'object') throw new Error('Invalid auth response');
    if (n.t === 0) return Number(n.s);
    if (n.t === 1) return unescapeString(n.s);
    if (n.t === 2) {
      if (!Object.hasOwn({0: true, 1: true, 2: true, 3: true}, n.s)) throw new Error('Unsupported auth value');
      return [null, undefined, true, false][n.s];
    }
    if (n.t === 4) {
      if (!refs.has(n.i)) throw new Error('Unknown auth response reference');
      return refs.get(n.i);
    }
    if (n.t === 9) {
      const a = []; refs.set(n.i, a);
      for (const item of n.a ?? []) a.push(item ? node(item, depth + 1) : undefined);
      return a;
    }
    if (n.t === 10 || n.t === 11 || n.t === 13 || n.t === 14) {
      const result = n.t === 13 || n.t === 14 ? new Error(unescapeString(n.m ?? 'Authentication failed')) : Object.create(null);
      refs.set(n.i, result);
      const keys = n.p?.k ?? [], values = n.p?.v ?? [];
      for (let i = 0; i < keys.length; i++) {
        if (typeof keys[i] !== 'string') throw new Error('Invalid auth response key');
        const k = unescapeString(keys[i]);
        if (k === '__proto__' || k === 'prototype' || k === 'constructor') continue;
        result[k] = node(values[i], depth + 1);
      }
      return result;
    }
    throw new Error('Unsupported authentication response type');
  }
  return node(typeof payload?.t === 'object' ? payload.t : payload);
}

export function assertPortalOrigin(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    const e = new Error('Request origin is not allowed'); e.status = 403; throw e;
  }
}

function adminCookie(request) {
  return (request.headers.get('cookie') ?? '').split(';').map((x) => x.trim())
    .filter((x) => x.startsWith('auapw_admin=')).join('; ');
}

function responseCookies(headers) {
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  if (typeof headers.getAll === 'function') return headers.getAll('Set-Cookie');
  const combined = headers.get('set-cookie');
  return combined ? combined.split(/,(?=\s*[^;,=\s]+=[^;,]*)/) : [];
}

/** Returns {data, headers, status}; forward headers on the portal response. */
export async function stagingRpc(env, request, id, data, method = 'POST') {
  if (!Object.values(AUTH_RPC).includes(id)) throw new Error('Authentication RPC is not allowlisted');
  if (method !== 'GET' && method !== 'POST') throw new Error('Authentication method is not allowed');
  if (method === 'POST' && request.method !== 'POST') {
    const e = new Error('Authentication requires a POST request'); e.status = 405; throw e;
  }
  assertPortalOrigin(request);
  if (!env.STAGING || typeof env.STAGING.fetch !== 'function') throw new Error('Staging service binding is unavailable');
  const target = new URL('/_serverFn/' + id, STAGING_ORIGIN);
  const headers = new Headers({
    'accept': 'application/json',
    'x-tsr-serverFn': 'true',
    'origin': STAGING_ORIGIN,
    'referer': STAGING_ORIGIN + '/admin/login',
    'host': target.host,
    'user-agent': request.headers.get('user-agent') ?? '',
  });
  const cookie = adminCookie(request);
  if (cookie) headers.set('cookie', cookie);
  // The client-supplied X-Forwarded-For is not trusted. Cloudflare supplies this IP.
  const clientIp = request.headers.get('cf-connecting-ip');
  if (clientIp) headers.set('cf-connecting-ip', clientIp);
  let body;
  if (method === 'GET') {
    if (data !== undefined) target.searchParams.set('payload', JSON.stringify(encodeAuthPayload({data})));
  } else {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(encodeAuthPayload(data === undefined ? {} : {data}));
  }
  const upstream = await env.STAGING.fetch(new Request(target, {method, headers, body, redirect: 'manual'}));
  if (upstream.status >= 300 && upstream.status < 400) throw new Error('Unexpected authentication redirect');
  const outputHeaders = new Headers({'cache-control': 'no-store'});
  for (const cookieValue of responseCookies(upstream.headers)) {
    if (/^auapw_admin=/i.test(cookieValue.trim())) outputHeaders.append('set-cookie', cookieValue.replace(/;\s*domain=[^;]+/ig, ''));
  }
  if (!upstream.headers.get('content-type')?.includes('application/json')) {
    const e = new Error('The existing authentication service could not complete this request');
    e.status = upstream.status === 403 ? 403 : 502; throw e;
  }
  const raw = await upstream.json();
  const parsed = upstream.headers.get('x-tss-serialized') === 'true' ? decodeAuthResponse(raw) : raw;
  if (parsed instanceof Error || parsed?.error) {
    const e = new Error('The existing authentication service rejected this request');
    e.status = upstream.ok ? 400 : upstream.status; throw e;
  }
  return {data: parsed && Object.hasOwn(parsed, 'result') ? parsed.result : parsed, headers: outputHeaders, status: upstream.status};
}

export const getSession = (env, request) => stagingRpc(env, request, AUTH_RPC.session, undefined, 'GET');
export const login = (env, request, data) => stagingRpc(env, request, AUTH_RPC.login, data);
export const loginTotp = (env, request, data) => stagingRpc(env, request, AUTH_RPC.totp, data);
// This uses an already configured staging access key; it never retrieves or sets one.
export const loginKey = (env, request, data) => stagingRpc(env, request, AUTH_RPC.key, data);
export const logout = (env, request) => stagingRpc(env, request, AUTH_RPC.logout);
