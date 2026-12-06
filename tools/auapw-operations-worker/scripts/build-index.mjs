import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createUploadPackage } from './package-upload.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const markdown = value => String(value).replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
const names = {
  json: 'cloudflare-upload.json',
  gzip: 'cloudflare-upload.json.gz',
  report: 'AUAPW_CRM_SALES_RELEASE_2026_11_29.md',
  receipt: 'release-20261129-sales-crm.json',
  manifest: 'manifest.json',
};

function item(file, bytes, extra = {}) {
  return { file, bytes: bytes.length, sha256: hash(bytes), ...extra };
}

function renderMarkdown(index) {
  const state = index.recordedDeployment.matchesPackage
    ? 'Both files exactly match the package recorded in the deployment receipt.'
    : 'These files differ from the recorded deployment. The receipt describes the earlier release, not this package.';
  return `# AUAPW build file index

Build: \`${index.build}\`  
Main module: \`${index.mainModule}\`  
Runtime modules: **${index.moduleCount}**  
${state}

## Both deployment files

| File | Format | Bytes | SHA-256 |
|---|---|---:|---|
${index.artifacts.map(artifact => `| [${artifact.file}](${artifact.file}) | ${artifact.compression === 'gzip' ? 'Gzip-compressed JSON' : 'UTF-8 JSON'} | ${artifact.bytes} | \`${artifact.sha256}\` |`).join('\n')}

The gzip file expands to the exact JSON file. They contain the same application; use the representation required by your upload workflow. The JSON payload contains deployment metadata and all ${index.moduleCount} JavaScript modules. It is an upload package, not a standalone HTML website.

## Reference files

| File | Purpose | Bytes |
|---|---|---:|
${index.references.map(reference => `| [${reference.file}](${reference.file}) | ${markdown(reference.purpose)} | ${reference.bytes} |`).join('\n')}

The report includes feature behavior and remaining provider/account configuration. Its original repository checksum and any link-only adjustments for this portable folder are recorded in the structured index. The receipt is historical deployment evidence; it is not refreshed by generating this index. A package comparison does not perform another live deployment or health check.

## Module index

| Module | Bytes | SHA-256 |
|---|---:|---|
${index.modules.map(module => `| \`${module.name}\` | ${module.bytes} | \`${module.sha256}\` |`).join('\n')}

Combined module size: **${index.totalModuleBytes} bytes**. The source-input inventory is recorded in [manifest.json](manifest.json).

## Release report contents

${index.reportHeadings.map(heading => '- ' + markdown(heading)).join('\n')}

## Open and verify

Open [index.html](index.html) for the browsable index, or [release-index.json](release-index.json) for structured metadata. Keep the files in the same directory so their relative links work. The SHA256SUMS file covers both payloads and every accompanying index/reference file.

Rebuild and regenerate this index from the Worker project with \`npm run package\`. To regenerate only the index for an existing verified package, use \`npm run index\`. Neither command deploys a Worker or sends a customer message.
`;
}

function renderHtml(index) {
  const state = index.recordedDeployment.matchesPackage
    ? 'Matches the recorded deployed package'
    : 'Differs from the recorded deployed package';
  const sizes = bytes => new Intl.NumberFormat('en-US').format(bytes) + ' bytes';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>AUAPW · Build file index</title>
<style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#0b1420;color:#e6eef6}*{box-sizing:border-box}body{margin:0}main{max-width:1140px;margin:auto;padding:48px 24px 64px}a{color:#85e6f3;text-underline-offset:4px}a:hover{color:#fff}a:focus-visible{outline:3px solid #85e6f3;outline-offset:5px}header{padding-bottom:28px;border-bottom:1px solid #294150}.eyebrow{font-size:.75rem;letter-spacing:.18em;color:#85e6f3;font-weight:700}h1{font-size:clamp(2rem,5vw,3.4rem);line-height:1.1;margin:14px 0}h2{font-size:1.35rem;margin:0 0 18px}h3{font-size:1.1rem;margin:0 0 12px}p{line-height:1.65;color:#b9c9d7}.facts{display:flex;gap:12px;flex-wrap:wrap;margin:22px 0 0}.facts span{padding:8px 12px;border:1px solid #294150;border-radius:6px;font-size:.85rem}section{margin-top:34px}.cards{display:grid;grid-template-columns:1fr 1fr;gap:18px}.card{background:#132331;border:1px solid #345162;border-radius:12px;padding:24px;min-width:0}.label{color:#9badbd;font-size:.8rem;margin:18px 0 6px}.download{display:inline-block;margin-top:18px;padding:11px 16px;border:1px solid #75deed;background:#153d4a;border-radius:6px;text-decoration:none;font-weight:650}code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.85em;overflow-wrap:anywhere}.checksum{display:block;line-height:1.65;color:#bdd5e5;word-break:break-all}.table-wrap{overflow:auto;border:1px solid #294150;border-radius:10px}table{border-collapse:collapse;width:100%;font-size:.88rem}caption{padding:16px;text-align:left;color:#b9c9d7}th,td{padding:13px 16px;text-align:left;border-top:1px solid #294150;vertical-align:top}thead th{border-top:0;color:#cde4ef;background:#132331}td:nth-child(2){white-space:nowrap}.modules td:last-child{min-width:310px}.note{padding:16px 20px;border-left:3px solid #85e6f3;background:#102330}.references{line-height:1.8;padding-left:20px}.contents{columns:2;column-gap:32px;line-height:1.8;padding-left:20px}.contents li{break-inside:avoid}footer{margin-top:40px;padding-top:20px;border-top:1px solid #294150;font-size:.85rem}@media(max-width:700px){main{padding:28px 16px 40px}.cards{grid-template-columns:1fr}.contents{columns:1}.card{padding:20px}th,td{padding:12px}}
</style></head><body><main>
<header><div class="eyebrow">AUAPW · CLOUDFLARE RELEASE</div><h1>Build file index</h1><p>Two file formats containing the same complete Worker application, with one shared module inventory and release evidence.</p><div class="facts"><span>${escape(index.build)}</span><span>${index.moduleCount} runtime modules</span><span>${escape(state)}</span></div></header>
<section aria-labelledby="files"><h2 id="files">Both deployment files</h2><div class="cards">${index.artifacts.map(artifact => `<article class="card"><h3>${escape(artifact.file)}</h3><p>${artifact.compression === 'gzip' ? 'Compressed copy. Expands to the exact JSON package.' : 'Complete JSON package with deployment metadata and all runtime modules.'}</p><strong>${escape(sizes(artifact.bytes))}</strong><div class="label">SHA-256</div><code class="checksum">${escape(artifact.sha256)}</code><a class="download" href="${escape(artifact.file)}" download>Download ${artifact.compression === 'gzip' ? 'compressed package' : 'JSON package'}</a></article>`).join('')}</div><p class="note">These are two representations of one build. The package requires the Cloudflare upload workflow; it is not a standalone HTML website.</p></section>
<section aria-labelledby="references"><h2 id="references">Release evidence and other indexes</h2><ul class="references">${index.references.map(reference => `<li><a href="${escape(reference.file)}">${escape(reference.file)}</a> — ${escape(reference.purpose)}</li>`).join('')}<li><a href="release-index.json">release-index.json</a> — structured artifact and module index</li><li><a href="BUILD_INDEX.md">BUILD_INDEX.md</a> — text version of this index</li><li><a href="SHA256SUMS">SHA256SUMS</a> — checksums for every file in this directory's indexed release</li></ul><p>The receipt records a prior deployment. Generating this index compares file contents; it does not run a new deployment or live health check.</p></section>
<section aria-labelledby="modules"><h2 id="modules">Shared module index</h2><div class="table-wrap"><table class="modules"><caption>${index.moduleCount} JavaScript modules · ${escape(sizes(index.totalModuleBytes))} before packaging</caption><thead><tr><th scope="col">Module</th><th scope="col">Bytes</th><th scope="col">SHA-256</th></tr></thead><tbody>${index.modules.map(module => `<tr><td><code>${escape(module.name)}</code></td><td>${escape(new Intl.NumberFormat('en-US').format(module.bytes))}</td><td><code class="checksum">${escape(module.sha256)}</code></td></tr>`).join('')}</tbody></table></div></section>
<section aria-labelledby="report"><h2 id="report">Release report contents</h2><ul class="contents">${index.reportHeadings.map(heading => `<li>${escape(heading)}</li>`).join('')}</ul></section>
<footer><p>Keep these files together so all relative links work. From the Worker project, run <code>npm run package</code> to rebuild both files and their index, or <code>npm run index</code> to index an existing verified package.</p></footer>
</main></body></html>\n`;
}

async function main() {
  // Reuse the reviewed packaging validator; the index never alters upload schema.
  const expected = await createUploadPackage(root);
  const [json, gzip, manifestBytes, sourceReport, receiptBytes] = await Promise.all([
    readFile(path.join(root, 'dist', names.json)),
    readFile(path.join(root, 'dist', names.gzip)),
    readFile(path.join(root, 'dist', names.manifest)),
    readFile(path.join(root, '../../docs', names.report)),
    readFile(path.join(root, names.receipt)),
  ]);
  if (!json.equals(Buffer.from(expected.json, 'utf8')) || !gzip.equals(expected.gzip)
    || !gunzipSync(gzip).equals(json)) throw new Error('Build index: the two artifacts do not match the verified package. Run npm run package.');
  const report = Buffer.from(sourceReport.toString('utf8').replaceAll(
    '](../tools/auapw-operations-worker/' + names.receipt + ')',
    '](' + names.receipt + ')',
  ));
  const receipt = JSON.parse(receiptBytes.toString('utf8'));
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const modules = expected.artifact.modules.map(({ name, type, bytes, sha256 }) => ({ name, type, bytes, sha256 }));
  const receiptModules = Array.isArray(receipt.package?.modules) ? receipt.package.modules.map(module => ({ name: module.file, bytes: module.bytes, sha256: module.sha256 })) : [];
  const matchesPackage = receipt.build === expected.artifact.build && receipt.package?.bytes === gzip.length
    && receipt.package?.sha256 === hash(gzip)
    && isDeepStrictEqual(receiptModules, modules.map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 })));
  const references = [
    item(names.report, report, {
      repositoryPath: 'docs/' + names.report,
      repositorySha256: hash(sourceReport),
      contentAdjustments: report.equals(sourceReport) ? [] : ['Adjusted the deployment-receipt link to a sibling path for this portable folder.'],
      purpose: 'Feature behavior, configuration instructions and release boundaries',
    }),
    item(names.receipt, receiptBytes, { repositoryPath: 'tools/auapw-operations-worker/' + names.receipt, purpose: 'Recorded deployment, package hashes and verification evidence' }),
    item(names.manifest, manifestBytes, { purpose: 'Runtime module and authoring-input build manifest' }),
  ];
  const index = {
    schemaVersion: 1,
    kind: 'auapw-build-file-index',
    build: expected.artifact.build,
    mainModule: expected.artifact.metadata.main_module,
    moduleCount: modules.length,
    totalModuleBytes: modules.reduce((sum, module) => sum + module.bytes, 0),
    artifacts: [
      item(names.json, json, { mediaType: 'application/json', encoding: 'utf-8', compression: 'none' }),
      item(names.gzip, gzip, { mediaType: 'application/gzip', compression: 'gzip', expandsTo: names.json }),
    ],
    exactDecompressionMatch: true,
    modules,
    sourceInputs: manifest.sourceInputs,
    sourceInputsRelativeTo: 'tools/auapw-operations-worker',
    references,
    reportHeadings: [...report.toString('utf8').matchAll(/^## (.+)$/gm)].map(match => match[1]),
    recordedDeployment: {
      matchesPackage,
      recordedBuild: receipt.build,
      implementationCommit: receipt.source?.implementationCommit ?? null,
      sourceTree: receipt.source?.tree ?? null,
      deploymentId: receipt.deployment?.deploymentId ?? null,
      versionId: receipt.deployment?.versionId ?? null,
      deployedAt: receipt.deployment?.deployedAt ?? null,
      liveStatusRecheckedByIndex: false,
    },
  };
  const files = new Map([
    [names.json, json], [names.gzip, gzip], [names.manifest, manifestBytes],
    [names.report, report], [names.receipt, receiptBytes],
    ['release-index.json', Buffer.from(JSON.stringify(index, null, 2) + '\n')],
    ['BUILD_INDEX.md', Buffer.from(renderMarkdown(index))],
    ['index.html', Buffer.from(renderHtml(index))],
  ]);
  for (const [name, bytes] of files) await writeFile(path.join(root, 'dist', name), bytes);
  await writeFile(path.join(root, 'dist/SHA256SUMS'), [...files].map(([name, bytes]) => hash(bytes) + '  ' + name).join('\n') + '\n');
  console.log(`Indexed both deployment files, ${modules.length} modules, and ${references.length} reference files.`);
  console.log(`Recorded deployed package match: ${matchesPackage ? 'yes' : 'no — receipt preserved as earlier release evidence'}.`);
  console.log('Open dist/index.html or dist/BUILD_INDEX.md. Structured index: dist/release-index.json.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
