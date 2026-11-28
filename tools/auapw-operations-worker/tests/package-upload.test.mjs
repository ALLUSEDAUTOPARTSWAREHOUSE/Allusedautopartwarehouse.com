import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MODULE_NAMES, SOURCE_INPUT_NAMES, createUploadPackage } from '../scripts/package-upload.mjs';
import { validateDeploymentConfiguration } from '../scripts/deployment-config.mjs';

async function fixture(t) {
  const temporary = await mkdtemp(path.join(tmpdir(), 'auapw-upload-test-'));
  const root = path.join(temporary, 'tools/auapw-operations-worker');
  t.after(() => rm(temporary, { recursive: true, force: true }));
  await mkdir(path.join(root, 'src'), { recursive: true });
  await mkdir(path.join(root, 'dist'));
  const files = [];
  for (const name of MODULE_NAMES) {
    const content = name === 'worker.js' ? "export const BUILD = 'test-build';\nexport default { fetch() { return new Response('fixture'); } };\n" : `// Synthetic ${name}\nexport const example = 'fixture';\n`;
    await writeFile(path.join(root, 'src', name), content);
    await writeFile(path.join(root, 'dist', name), content);
    files.push({ file: name, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex') });
  }
  const settings = [];
  for (const name of ['deployment.json', 'wrangler.json', 'preserved-runtime.json']) {
    const content = await readFile(new URL(`../${name}`, import.meta.url));
    await writeFile(path.join(root, name), content);
    if (name === 'deployment.json') await writeFile(path.join(root, 'dist', name), content);
    settings.push(JSON.parse(content));
  }
  const sourceInputs = [];
  for (const name of SOURCE_INPUT_NAMES) {
    const filename = path.resolve(root, name);
    await mkdir(path.dirname(filename), { recursive: true });
    const content = `// Synthetic authoring input: ${name}\n`;
    await writeFile(filename, content);
    sourceInputs.push({ file: name, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex') });
  }
  const manifest = { build: 'test-build', files, sourceInputs, configuration: validateDeploymentConfiguration(...settings) };
  await writeFile(path.join(root, 'dist/manifest.json'), JSON.stringify(manifest));
  return { root, manifest };
}

test('verified upload JSON and gzip are deterministic and preserve every module byte', async t => {
  const { root } = await fixture(t);
  const first = await createUploadPackage(root);
  const second = await createUploadPackage(root);
  assert.equal(first.json, second.json);
  assert.deepEqual(first.gzip, second.gzip);
  assert.equal(gunzipSync(first.gzip).toString('utf8'), first.json);
  assert.equal(first.artifact.schemaVersion, 1);
  assert.equal(first.artifact.build, 'test-build');
  assert.equal(first.artifact.metadata.main_module, 'worker.js');
  assert.deepEqual(first.artifact.modules.map(module => module.name), [...MODULE_NAMES]);
  for (const module of first.artifact.modules) {
    assert.equal(module.type, 'application/javascript+module');
    assert.equal(module.bytes, Buffer.byteLength(module.content));
    assert.equal(module.sha256, createHash('sha256').update(module.content).digest('hex'));
    assert.deepEqual(Buffer.from(module.content), await readFile(path.join(root, 'dist', module.name)));
  }
  assert.equal(first.json.includes(root), false);
});

test('missing built modules stop packaging', async t => {
  const { root } = await fixture(t);
  await rm(path.join(root, 'dist/ai.js'));
  await assert.rejects(createUploadPackage(root), /dist\/ai\.js is missing/);
});

test('same-size tampering and byte-count changes are rejected', async t => {
  for (const mode of ['same-size', 'larger']) {
    await t.test(mode, async t => {
      const { root } = await fixture(t);
      const target = path.join(root, 'dist/data.js');
      const content = await readFile(target, 'utf8');
      await writeFile(target, mode === 'same-size' ? content.replace('fixture', 'changed') : content + '// altered\n');
      await assert.rejects(createUploadPackage(root), mode === 'same-size' ? /SHA-256 does not match/ : /byte count does not match/);
    });
  }
});

test('source changes after building stop packaging', async t => {
  const { root } = await fixture(t);
  await writeFile(path.join(root, 'src/data.js'), '// Changed after the build\n');
  await assert.rejects(createUploadPackage(root), /src\/data\.js changed after the build/);
});

test('authoring and canonical knowledge inputs cannot change behind generated modules', async t => {
  for (const name of SOURCE_INPUT_NAMES) {
    await t.test(name, async t => {
      const { root } = await fixture(t);
      await writeFile(path.resolve(root, name), '// Changed after generating the modules\n');
      await assert.rejects(createUploadPackage(root), /changed after the build/);
    });
  }
});

test('builds without a complete source-input fingerprint inventory are rejected', async t => {
  const { root, manifest } = await fixture(t);
  delete manifest.sourceInputs;
  await writeFile(path.join(root, 'dist/manifest.json'), JSON.stringify(manifest));
  await assert.rejects(createUploadPackage(root), /source-input inventory is missing/);
  manifest.sourceInputs = [];
  await writeFile(path.join(root, 'dist/manifest.json'), JSON.stringify(manifest));
  await assert.rejects(createUploadPackage(root), /source-input inventory does not match/);
});

test('deployment metadata changes after building stop packaging', async t => {
  const { root } = await fixture(t);
  const filename = path.join(root, 'deployment.json');
  const metadata = JSON.parse(await readFile(filename));
  metadata.annotations = { 'workers/message': 'Changed after the build' };
  await writeFile(filename, JSON.stringify(metadata));
  await assert.rejects(createUploadPackage(root), /deployment\.json changed after the build/);
});

test('missing, duplicate, unexpected and path-traversal inventory entries are rejected', async t => {
  const cases = {
    missing: manifest => { manifest.files.pop(); },
    duplicate: manifest => { manifest.files[1] = manifest.files[0]; },
    unexpected: manifest => { manifest.files[1].file = 'unreviewed.js'; },
    traversal: manifest => { manifest.files[1].file = '../deployment.json'; },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    await t.test(name, async t => {
      const { root, manifest } = await fixture(t);
      mutate(manifest);
      await writeFile(path.join(root, 'dist/manifest.json'), JSON.stringify(manifest));
      await assert.rejects(createUploadPackage(root), /module inventory must contain/);
    });
  }
});

test('the manifest build must identify the packaged Worker', async t => {
  const { root, manifest } = await fixture(t);
  manifest.build = 'different-build';
  await writeFile(path.join(root, 'dist/manifest.json'), JSON.stringify(manifest));
  await assert.rejects(createUploadPackage(root), /Worker build identifier does not match/);
});

test('current deployment configuration is revalidated before an upload is produced', async t => {
  const { root } = await fixture(t);
  const filename = path.join(root, 'wrangler.json');
  const config = JSON.parse(await readFile(filename));
  config.services[0].service = 'wrong-authentication-service';
  await writeFile(filename, JSON.stringify(config));
  await assert.rejects(createUploadPackage(root), /STAGING.service does not match/);
});
