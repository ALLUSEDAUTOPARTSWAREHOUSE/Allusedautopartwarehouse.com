import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateDeploymentConfiguration } from '../scripts/deployment-config.mjs';

function fixture() {
  return ['deployment.json', 'wrangler.json', 'preserved-runtime.json'].map(file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')));
}

test('both deployment paths preserve the existing live runtime and optional settings', () => {
  const result = validateDeploymentConfiguration(...fixture());
  assert.equal(result.worker, 'auapw-admin-preview');
  assert.equal(result.unlistedVariablesPreserved, true);
  assert.equal(result.queueConsumerVerified, true);
});

test('same binding name cannot redirect operations writes to the source database', () => {
  const [metadata, config, runtime] = fixture();
  metadata.bindings.find(binding => binding.name === 'OPS').database_id = runtime.sourceDatabase.id;
  assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /OPS.database_id/);
});

test('identity provisioning cannot target another database or allow updates to existing accounts', () => {
  for (const mutate of [
    (metadata, config, runtime) => { metadata.bindings.find(binding => binding.name === 'IDENTITY').database_id = runtime.operationsDatabase.id; },
    (metadata, config, runtime) => { config.d1_databases.find(binding => binding.binding === 'IDENTITY').database_id = runtime.operationsDatabase.id; },
    (metadata, config, runtime) => { runtime.identityDatabase.existingAccountsMutable = true; },
    (metadata, config, runtime) => { runtime.identityDatabase.insertTables.push('sessions'); },
  ]) {
    const values = fixture();
    mutate(...values);
    assert.throws(() => validateDeploymentConfiguration(...values), /IDENTITY.database_id|Existing identity accounts|Identity insert tables/);
  }
});

test('Wrangler database and authentication service drift prevent packaging', () => {
  for (const mutate of [config => { config.d1_databases[0].database_id = 'wrong-db'; }, config => { config.services[0].service = 'wrong-sign-in'; }]) {
    const [metadata, config, runtime] = fixture();
    mutate(config);
    assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /does not match/);
  }
});

test('duplicate names and an unexpected resource are rejected', () => {
  for (const extra of [{ name: 'OPS', type: 'd1', database_id: 'other' }, { name: 'OTHER', type: 'd1', database_id: 'other' }]) {
    const [metadata, config, runtime] = fixture();
    metadata.bindings.push(extra);
    assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /duplicate|resource binding names/);
  }
});

test('releases cannot silently delete dashboard budgets or provider credentials', () => {
  for (const type of ['secret_text', 'plain_text', 'json']) {
    const [metadata, config, runtime] = fixture();
    metadata.keep_bindings = metadata.keep_bindings.filter(value => value !== type);
    assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /must preserve/);
  }
  const [metadata, config, runtime] = fixture();
  config.keep_vars = false;
  assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /preserve dashboard variables/);
});

test('committed secret values are rejected before packaging', () => {
  const [metadata, config, runtime] = fixture();
  metadata.bindings.push({ name: 'EXAMPLE_API_KEY', type: 'secret_text', text: 'synthetic-test-value' });
  assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /Secret values/);
});

test('cron, queue and trace configuration cannot drift silently', () => {
  for (const mutate of [config => { config.triggers.crons = []; }, config => { config.queues.consumers[0].max_concurrency = 10; }, config => { config.observability.traces.enabled = false; }]) {
    const [metadata, config, runtime] = fixture();
    mutate(config);
    assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /does not match/);
  }
});

test('a different deployment account is rejected', () => {
  const [metadata, config, runtime] = fixture();
  config.account_id = 'wrong-account';
  assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /Cloudflare account/);
});

test('optional review budgets match across deployment paths', () => {
  const [metadata, config, runtime] = fixture();
  metadata.bindings.push({ name: 'REVIEW_DAILY_BUDGET', type: 'plain_text', text: '5' });
  config.vars = { REVIEW_DAILY_BUDGET: '100' };
  assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /Optional variable values/);
  config.vars.REVIEW_DAILY_BUDGET = '5';
  assert.deepEqual(validateDeploymentConfiguration(metadata, config, runtime).explicitVariableNames, ['REVIEW_DAILY_BUDGET']);
  config.vars.OPS = 'wrong-database';
  assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /duplicate binding names/);
});

test('an invalid preservation shape or zero sampling prevents packaging', () => {
  const [metadata, config, runtime] = fixture();
  metadata.keep_bindings = 'secret_text,plain_text,json';
  assert.throws(() => validateDeploymentConfiguration(metadata, config, runtime), /array of strings/);
  const [nextMetadata, nextConfig, nextRuntime] = fixture();
  nextMetadata.observability.traces.head_sampling_rate = 0;
  nextConfig.observability.traces.head_sampling_rate = 0;
  assert.throws(() => validateDeploymentConfiguration(nextMetadata, nextConfig, nextRuntime), /positive sampling rate/);
});
