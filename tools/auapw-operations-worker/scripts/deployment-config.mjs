import { isDeepStrictEqual } from 'node:util';

function requireConfig(condition, message) {
  if (!condition) throw new Error(`Deployment configuration: ${message}`);
}

function same(actual, expected, label) {
  requireConfig(isDeepStrictEqual(actual, expected), `${label} does not match the preserved runtime.`);
}

function uniqueBindings(bindings, label) {
  requireConfig(Array.isArray(bindings), `${label} bindings are missing.`);
  const names = bindings.map(binding => binding.name);
  requireConfig(names.every(name => typeof name === 'string' && name.length > 0), `${label} has an unnamed binding.`);
  requireConfig(new Set(names).size === names.length, `${label} has duplicate binding names.`);
  return new Map(bindings.map(binding => [binding.name, binding]));
}

// Compare both supported deployment paths before packaging. A matching binding
// name is insufficient: a wrong database ID could redirect operational writes.
export function validateDeploymentConfiguration(metadata, config, runtime) {
  same(config.account_id, runtime.accountId, 'Cloudflare account');
  same(config.name, runtime.worker, 'Worker name');
  same(config.main, 'src/worker.js', 'Wrangler entry point');
  same(metadata.main_module, 'worker.js', 'Upload entry point');
  same(config.compatibility_date, metadata.compatibility_date, 'Compatibility date');
  requireConfig(/^\d{4}-\d{2}-\d{2}$/.test(config.compatibility_date), 'Compatibility date is missing.');
  same([...(config.compatibility_flags || [])].sort(), [...(metadata.compatibility_flags || [])].sort(), 'Compatibility flags');

  const uploaded = uniqueBindings(metadata.bindings, 'Upload');
  const configured = uniqueBindings([
    ...(config.ai ? [{ name: config.ai.binding, type: 'ai' }] : []),
    ...(config.d1_databases || []).map(value => ({ name: value.binding, type: 'd1', database_id: value.database_id })),
    ...(config.services || []).map(value => ({ name: value.binding, type: 'service', service: value.service, environment: value.environment || 'production' })),
    ...(config.queues?.producers || []).map(value => ({ name: value.binding, type: 'queue', queue_name: value.queue })),
  ], 'Wrangler');

  const expected = [
    { name: 'AI', type: 'ai' },
    { name: 'AI_QUEUE', type: 'queue', queue_name: runtime.queue },
    { name: 'READ', type: 'd1', database_id: runtime.sourceDatabase.id },
    { name: 'IDENTITY', type: 'd1', database_id: runtime.identityDatabase?.id },
    { name: 'OPS', type: 'd1', database_id: runtime.operationsDatabase.id },
    { name: 'STAGING', type: 'service', service: runtime.authenticationService, environment: 'production' },
  ];
  requireConfig(runtime.sourceDatabase.id !== runtime.operationsDatabase.id, 'Source and operations databases must be separate.');
  requireConfig(runtime.sourceDatabase.applicationWrites === false, 'The source READ binding must remain read-only for record queries.');
  same(runtime.identityDatabase?.binding, 'IDENTITY', 'Identity binding');
  same(runtime.identityDatabase?.id, runtime.sourceDatabase.id, 'Identity database must use the existing sign-in database');
  same(runtime.identityDatabase?.createOnlyTeamUsers, true, 'Identity create-only boundary');
  same(runtime.identityDatabase?.existingAccountsMutable, false, 'Existing identity accounts must not be updated');
  same(runtime.identityDatabase?.insertTables, ['users', 'audit_log', 'portal_user_creation_requests'], 'Identity insert tables');
  for (const binding of expected) {
    for (const [label, bindings] of [['Upload', uploaded], ['Wrangler', configured]]) {
      const actual = bindings.get(binding.name);
      requireConfig(Boolean(actual), `${label} is missing ${binding.name}.`);
      for (const [field, value] of Object.entries(binding)) same(actual[field], value, `${label} ${binding.name}.${field}`);
    }
  }
  same([...configured.keys()].sort(), expected.map(binding => binding.name).sort(), 'Wrangler resource binding names');
  const resourceNames = metadata.bindings.filter(binding => !['secret_text', 'plain_text', 'json'].includes(binding.type)).map(binding => binding.name).sort();
  same(resourceNames, expected.map(binding => binding.name).sort(), 'Upload resource binding names');
  requireConfig(metadata.bindings.every(binding => binding.type !== 'secret_text' || !Object.hasOwn(binding, 'text')), 'Secret values must not be stored in deployment files.');
  requireConfig(config.vars === undefined || (config.vars !== null && typeof config.vars === 'object' && !Array.isArray(config.vars)), 'Wrangler variables must be an object.');
  const variables = Object.entries(config.vars || {}).map(([name, value]) => typeof value === 'string' ? { name, type: 'plain_text', text: value } : { name, type: 'json', json: value });
  uniqueBindings([...configured.values(), ...variables], 'Wrangler resource and variable');
  const uploadedVariables = metadata.bindings.filter(binding => ['plain_text', 'json'].includes(binding.type)).map(binding => binding.type === 'plain_text' ? { name: binding.name, type: binding.type, text: binding.text } : { name: binding.name, type: binding.type, json: binding.json });
  const byName = (left, right) => left.name.localeCompare(right.name);
  same(uploadedVariables.sort(byName), variables.sort(byName), 'Optional variable values across deployment paths');

  requireConfig(config.keep_vars === true, 'Wrangler must preserve dashboard variables.');
  requireConfig(Array.isArray(metadata.keep_bindings) && metadata.keep_bindings.every(type => typeof type === 'string'), 'Preserved binding types must be an array of strings.');
  for (const type of ['secret_text', 'plain_text', 'json']) {
    requireConfig(metadata.keep_bindings?.includes(type), `Uploads must preserve existing ${type} bindings.`);
  }
  same(config.observability, metadata.observability, 'Observability configuration');
  requireConfig(config.observability?.enabled === true && config.observability.logs?.enabled === true && config.observability.traces?.enabled === true, 'Logs and traces must be enabled.');
  requireConfig(config.observability?.redact_query_string === true, 'Query strings must be redacted.');
  for (const section of [config.observability, config.observability.logs, config.observability.traces]) {
    const sample = section.head_sampling_rate ?? config.observability.head_sampling_rate ?? 1;
    requireConfig(typeof sample === 'number' && Number.isFinite(sample) && sample > 0 && sample <= 1, 'Enabled logs and traces require a positive sampling rate no greater than one.');
  }

  same([...(config.triggers?.crons || [])].sort(), runtime.schedules.map(schedule => schedule.cron).sort(), 'Schedules');
  requireConfig(config.queues?.consumers?.length === 1, 'Exactly one preserved queue consumer is required.');
  const consumer = config.queues.consumers[0];
  same(consumer.queue, runtime.queue, 'Consumer queue');
  same({
    batch_size: consumer.max_batch_size,
    max_wait_time_ms: consumer.max_batch_timeout * 1000,
    max_retries: consumer.max_retries,
    max_concurrency: consumer.max_concurrency,
    retry_delay: consumer.retry_delay,
  }, runtime.consumer.settings, 'Queue consumer settings');

  return { worker: config.name, resourceBindings: expected.map(binding => binding.name), unlistedVariablesPreserved: true, explicitVariableNames: variables.map(binding => binding.name), secretsPreserved: true, schedule: runtime.schedules.map(schedule => schedule.cron), queueConsumerVerified: true };
}
