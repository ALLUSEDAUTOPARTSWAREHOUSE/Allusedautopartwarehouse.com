import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateDeploymentConfiguration } from './deployment-config.mjs';

// An upload is the complete reviewed application, never an arbitrary collection
// of files found in dist. Keep this inventory aligned with scripts/build.mjs.
export const MODULE_NAMES = Object.freeze([
  'worker.js', 'ui.js', 'data.js', 'schema.js', 'staging-auth.js', 'clerk-auth.js', 'operations-desk.js', 'ai.js',
  'knowledge.js', 'knowledge-data.js', 'manual-records.js', 'reviews.js',
  'reviews-providers.js', 'review-links-page.js', 'team-users.js', 'chat.js', 'periods.js', 'dashboard-metrics.js', 'work-routing.js', 'crm.js', 'crm-activity.js', 'crm-justcall.js', 'chat-providers.js', 'record-collaboration.js',
]);

// These authoring files generate ui.js and knowledge-data.js. Comparing only
// the generated modules would miss edits made after the last build.
export const SOURCE_INPUT_NAMES = Object.freeze([
  'src/ui.html', 'src/workspace.css', 'src/operations-desk-ui.js', 'operations-desk.sql', 'src/knowledge-ui.js', 'src/reviews-ui.js', 'src/users-ui.js', 'users-schema.sql',
  'src/chat-ui.js', 'src/chat-ui.css', 'chat-schema.sql',
  'src/dashboard-ui.js', 'src/dashboard-ui.css', 'dashboard-schema.sql',
  'src/availability-ui.js', 'src/availability-ui.css', 'routing-schema.sql',
  'src/crm-ui.js', 'src/crm-ui.css', 'crm-schema.sql', 'crm-activity-schema.sql', 'crm-justcall-schema.sql',
  'src/collaboration-ui.js', 'src/collaboration-ui.css', 'collaboration-schema.sql',
  '../../lib/knowledge-starters.ts', '../../lib/knowledge-policy.ts',
  'scripts/build.mjs', 'scripts/generate-knowledge.mjs', '../../docs/AUAPW_MASTER_REQUIREMENTS_INDEX.md',
]);

function requirePackage(condition, message) {
  if (!condition) throw new Error(`Cloudflare upload: ${message}`);
}

async function requiredFile(root, relative) {
  try {
    return await readFile(path.join(root, relative));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`Cloudflare upload: ${relative} is missing. Run the Worker build before packaging.`);
    throw error;
  }
}

function parseJson(bytes, label) {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error(`Cloudflare upload: ${label} is not valid JSON.`);
  }
}

/** Validate a completed local build without changing it or contacting a service. */
export async function createUploadPackage(root) {
  const manifest = parseJson(await requiredFile(root, 'dist/manifest.json'), 'dist/manifest.json');
  requirePackage(manifest && typeof manifest === 'object' && !Array.isArray(manifest), 'the build manifest must be an object.');
  requirePackage(typeof manifest.build === 'string' && manifest.build.length > 0, 'the build identifier is missing.');
  requirePackage(Array.isArray(manifest.files), 'the module inventory is missing.');
  const names = manifest.files.map(file => file?.file);
  requirePackage(names.length === MODULE_NAMES.length && new Set(names).size === names.length
    && MODULE_NAMES.every(name => names.includes(name)), `the module inventory must contain each of the ${MODULE_NAMES.length} reviewed modules exactly once.`);

  requirePackage(Array.isArray(manifest.sourceInputs), 'the source-input inventory is missing. Rebuild before packaging.');
  const inputNames = manifest.sourceInputs.map(file => file?.file);
  requirePackage(inputNames.length === SOURCE_INPUT_NAMES.length && new Set(inputNames).size === inputNames.length
    && SOURCE_INPUT_NAMES.every(name => inputNames.includes(name)), 'the source-input inventory does not match the build inputs.');
  for (const name of SOURCE_INPUT_NAMES) {
    const recorded = manifest.sourceInputs.find(file => file.file === name);
    const current = await requiredFile(root, name);
    const sha256 = createHash('sha256').update(current).digest('hex');
    requirePackage(recorded.bytes === current.length && recorded.sha256 === sha256, `${name} changed after the build. Rebuild before packaging.`);
  }

  const sourceMetadata = await requiredFile(root, 'deployment.json');
  const builtMetadata = await requiredFile(root, 'dist/deployment.json');
  requirePackage(sourceMetadata.equals(builtMetadata), 'deployment.json changed after the build. Rebuild before packaging.');
  const metadata = parseJson(builtMetadata, 'dist/deployment.json');
  const config = parseJson(await requiredFile(root, 'wrangler.json'), 'wrangler.json');
  const runtime = parseJson(await requiredFile(root, 'preserved-runtime.json'), 'preserved-runtime.json');
  const configuration = validateDeploymentConfiguration(metadata, config, runtime);
  requirePackage(isDeepStrictEqual(configuration, manifest.configuration), 'the validated configuration changed after the build. Rebuild before packaging.');

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const modules = [];
  for (const name of MODULE_NAMES) {
    const recorded = manifest.files.find(file => file.file === name);
    requirePackage(Number.isSafeInteger(recorded.bytes) && recorded.bytes > 0, `${name} has an invalid manifest byte count.`);
    requirePackage(typeof recorded.sha256 === 'string' && /^[a-f0-9]{64}$/.test(recorded.sha256), `${name} has an invalid manifest SHA-256.`);
    const built = await requiredFile(root, `dist/${name}`);
    requirePackage(built.length === recorded.bytes, `${name} byte count does not match the build manifest.`);
    const sha256 = createHash('sha256').update(built).digest('hex');
    requirePackage(sha256 === recorded.sha256, `${name} SHA-256 does not match the build manifest.`);
    const source = await requiredFile(root, `src/${name}`);
    requirePackage(source.equals(built), `src/${name} changed after the build. Rebuild before packaging.`);
    let content;
    try {
      content = decoder.decode(built);
    } catch {
      throw new Error(`Cloudflare upload: ${name} must contain valid UTF-8 JavaScript.`);
    }
    requirePackage(Buffer.from(content, 'utf8').equals(built), `${name} cannot be serialized without changing its bytes.`);
    modules.push({ name, type: 'application/javascript+module', content, bytes: built.length, sha256 });
  }
  const workerBuild = modules[0].content.match(/export const BUILD\s*=\s*'([^']+)'/)?.[1];
  requirePackage(workerBuild === manifest.build, 'the Worker build identifier does not match the manifest.');

  // No timestamps, environment variables, absolute paths, or credentials are
  // read or included. Node's gzip header uses a fixed zero modification time.
  const artifact = { schemaVersion: 1, build: manifest.build, metadata, modules };
  const json = JSON.stringify(artifact, null, 2) + '\n';
  return { artifact, json, gzip: gzipSync(Buffer.from(json, 'utf8'), { level: 9 }) };
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = await createUploadPackage(root);
  await writeFile(path.join(root, 'dist/cloudflare-upload.json'), result.json);
  await writeFile(path.join(root, 'dist/cloudflare-upload.json.gz'), result.gzip);
  console.log(`Packaged ${result.artifact.modules.length} verified modules for ${result.artifact.build}.`);
  console.log(`dist/cloudflare-upload.json (${Buffer.byteLength(result.json, 'utf8')} bytes)`);
  console.log(`dist/cloudflare-upload.json.gz (${result.gzip.length} bytes)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
