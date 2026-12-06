import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dist/worker.js';

test('Clerk bearer sessions use the current linked staff identity and security policy', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users(id,name,email,role,is_active,must_change_password,totp_enabled);
    CREATE TABLE settings(key,value);
    INSERT INTO users VALUES ('s1','Alex','alex@example.test','sales',1,0,1);`);
  const origin = 'https://portal.example.test';
  const env = {
    CLERK_ISSUER: 'https://identity.example.test', CLERK_AUTHORIZED_PARTIES: origin,
    CLERK_JWT_KEY: publicKey.export({ type: 'spki', format: 'pem' }), CLERK_STAFF_IDS: '{"user_one":"s1"}',
    IDENTITY: { prepare: sql => ({ bind: id => ({ first: () => db.prepare(sql).get(id) }) }) }
  };
  const now = Math.floor(Date.now() / 1000);
  const claims = { v: 2, sub: 'user_one', sid: 'sess_one', azp: origin, iss: env.CLERK_ISSUER,
    nbf: now - 5, exp: now + 60, fva: [0, 1], role: 'admin' };
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  async function session(overrides = {}, signingKey = privateKey) {
    const data = encode({ alg: 'RS256' }) + '.' + encode({ ...claims, ...overrides });
    const jwt = data + '.' + sign('sha256', Buffer.from(data), signingKey).toString('base64url');
    return worker.fetch(new Request(origin + '/api/session', { headers: { authorization: 'Bearer ' + jwt } }), env, {});
  }
  const success = await session();
  assert.equal(success.status, 200);
  assert.equal((await success.json()).user.role, 'sales');
  for (const changes of [{ exp: now - 1 }, { nbf: now + 300 }, { azp: 'https://other.test' },
    { iss: origin }, { sts: 'pending' }, { sub: 'user_unknown' }, { fva: [0, -1] }]) {
    assert.equal((await session(changes)).status, 401);
  }
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.equal((await session({}, other.privateKey)).status, 401);
  db.exec('UPDATE users SET must_change_password=1');
  assert.equal((await session()).status, 403);
  db.exec('UPDATE users SET is_active=0');
  assert.equal((await session()).status, 401);
  db.close();
});
