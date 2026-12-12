export const meta = {
  name: 'review-changes',
  description: 'Review a diff (or chosen paths) across several dimensions, adversarially verify every finding, and loop until a round finds nothing new',
  whenToUse: 'Before opening or merging a PR, or to audit specific paths. args: { base?: "origin/main", paths?: string[], focus?: string, repo?: ".", maxRounds?: 3 }',
  phases: [
    { title: 'Scope', detail: 'resolve the diff or path list to review' },
    { title: 'Review', detail: 'one reviewer per dimension, then gap-driven reviewers' },
    { title: 'Verify', detail: 'batched adversarial verification of deduplicated findings' },
    { title: 'Critique', detail: 'completeness critic proposes the next round' },
  ],
}

// ---------- args ----------
const A = args && typeof args === 'object' ? args : {}
const REPO = A.repo || '.'
const BASE = A.base || 'origin/main'
const PATHS = Array.isArray(A.paths) ? A.paths.filter(p => typeof p === 'string' && p) : []
const FOCUS = typeof A.focus === 'string' ? A.focus : ''
const MAX_ROUNDS = Math.max(1, Math.min(Number(A.maxRounds) || 3, 6))
const VERIFY_BATCH = 8

// ---------- schemas ----------
const SCOPE_SCHEMA = {
  type: 'object',
  properties: {
    mode: { type: 'string', enum: ['diff', 'paths'] },
    base: { type: 'string', description: 'Resolved base ref (diff mode) or empty' },
    diffCommand: { type: 'string', description: 'Exact git command reviewers should run to see the change, or empty in paths mode' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          status: { type: 'string', description: 'A/M/D/R or "path"' },
          area: { type: 'string', description: 'e.g. api-route, admin-ui, storefront-page, component, lib, migration-script, cloudflare-worker, test, config, docs' },
          linesChanged: { type: 'number' },
        },
        required: ['path', 'area'],
      },
    },
    summary: { type: 'string', description: 'What the change does, in 3-6 sentences' },
    notes: { type: 'string', description: 'Anything reviewers must know: generated files skipped, binary files, huge files, missing base ref' },
  },
  required: ['mode', 'files', 'summary'],
}

const FINDING = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    line: { type: 'number' },
    severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
    category: { type: 'string' },
    title: { type: 'string', description: 'One line, the defect itself' },
    description: { type: 'string' },
    failure_scenario: { type: 'string', description: 'Concrete input/state -> wrong output, crash, or exposure' },
    suggested_fix: { type: 'string' },
  },
  required: ['file', 'line', 'severity', 'category', 'title', 'failure_scenario'],
}
const FINDINGS_SCHEMA = {
  type: 'object',
  properties: { findings: { type: 'array', items: FINDING } },
  required: ['findings'],
}

const VERDICTS_SCHEMA = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          verdict: { type: 'string', enum: ['confirmed', 'plausible', 'refuted'] },
          severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
          reasoning: { type: 'string' },
          evidence: { type: 'string', description: 'file:line references, command output, or doc citation that decided it' },
        },
        required: ['id', 'verdict', 'reasoning'],
      },
    },
  },
  required: ['verdicts'],
}

const CRITIC_SCHEMA = {
  type: 'object',
  properties: {
    gaps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'short kebab-case label' },
          prompt: { type: 'string', description: 'Self-contained review instruction for one more reviewer: which files, which failure mode to hunt' },
        },
        required: ['key', 'prompt'],
      },
    },
    rationale: { type: 'string' },
  },
  required: ['gaps'],
}

// ---------- dimensions ----------
const DIMENSIONS = [
  {
    key: 'correctness',
    prompt: `Hunt for logic bugs: wrong conditions, off-by-one, unhandled null/undefined, missing await or unhandled promise rejections, wrong HTTP status or response shape, race conditions between concurrent requests, state that is mutated but never persisted, error paths that swallow failures, and behavior that contradicts the change's own tests or docs.`,
  },
  {
    key: 'security',
    prompt: `Hunt for security defects. In this repo pay special attention to: authorization on every route under app/api/admin, app/api/staff, app/api/portal, app/api/customer, app/api/orders, app/api/order-operations and the Cloudflare worker in tools/auapw-operations-worker (is the caller's session checked against the specific resource id, or does it trust a client-supplied id/role?); signature verification in app/api/webhooks and app/api/payment-gateways; shared-secret checks in app/api/cron; SSRF in routes that fetch a user-supplied URL (product-image, vin-decode, smart-search); SQL built from strings; XSS via dangerouslySetInnerHTML or HTML built from template strings (including worker-rendered UI); secrets or server-only env vars reachable from "use client" modules; open redirects; unbounded loops or reads driven by request input.`,
  },
  {
    key: 'framework',
    prompt: `Check framework and platform usage. AGENTS.md warns this Next.js version differs from your training data: if node_modules/next/dist/docs exists, read the relevant guide there before asserting any Next.js API is wrong, and cite it in the finding; if it does not exist, only flag framework misuse you can prove from code in this repo (e.g. inconsistent with how every other route does it). Look at server/client component boundaries, route handler signatures, params/searchParams handling, caching and revalidation, metadata, middleware/proxy, and for tools/auapw-operations-worker the Cloudflare Workers runtime (no Node APIs unless compat flags allow, D1/KV binding usage, request routing in worker.js).`,
  },
  {
    key: 'data',
    prompt: `Check data handling: migration scripts under scripts/migrate-*.mjs and any SQL (idempotent? safe to re-run? destructive without backup?), mismatches between schema and the code that reads/writes it, missing indexes for new query patterns, timezone/date handling, money/price arithmetic in floats, pagination without bounds, and data that should be validated at the boundary but is not.`,
  },
  {
    key: 'ux-seo',
    prompt: `Check user-facing quality of this auto-parts storefront and its admin/CRM UIs: broken or inaccessible markup (missing labels, alt text, keyboard traps, buttons that are divs), responsive layout regressions, loading/error/empty states that are missing, SEO regressions on public pages (title/description/canonical/structured data/noindex mistakes, broken internal links), and copy that contradicts behavior. Only report concrete defects, not style preferences.`,
  },
  {
    key: 'tests',
    prompt: `Check tests: behavior changed or added without a test that would catch its regression, tests that assert the wrong thing or can never fail, tests that will fail against the current code (run the narrowest relevant test file if dependencies are installed: "node --test <file>" for scripts/*.test.cjs, or the worker's own test runner for tools/auapw-operations-worker/tests), and fixtures that drifted from real data shapes. Report a missing test only when you can name the specific regression it would catch.`,
  },
]

// ---------- helpers ----------
const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 }
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const scopeBlock = scope => {
  const list = scope.files.map(f => `- ${f.path}${f.status ? ` [${f.status}]` : ''} (${f.area})`).join('\n')
  const how = scope.mode === 'diff'
    ? `See the change with: ${scope.diffCommand || `git diff ${scope.base}...HEAD`} (run inside ${REPO}). Read surrounding code, not just the hunk, before concluding anything.`
    : `Review these paths in full (run inside ${REPO}).`
  return `Repository: ${REPO}
${how}
Change summary: ${scope.summary}
${scope.notes ? `Notes: ${scope.notes}\n` : ''}${FOCUS ? `Reviewer focus requested by the user: ${FOCUS}\n` : ''}Files in scope:
${list}`
}

const reviewerPrompt = (scope, lens, seenTitles) => `You are one reviewer in a multi-reviewer code review. Stay inside your lens; other reviewers cover the rest.

${scopeBlock(scope)}

Your lens: ${lens}

Rules:
- Report only defects in the files in scope (in diff mode: introduced or made worse by the change, unless it is a critical pre-existing issue in touched code; mark those with category "pre-existing").
- Every finding needs a concrete failure_scenario and an exact file and line. No speculative "consider" items, no style nits.
- Do not modify any files.
${seenTitles.length ? `- Already reported (do not repeat these):\n${seenTitles.map(t => `  - ${t}`).join('\n')}\n` : ''}Return an empty findings array if you find nothing real.`

const verifyPrompt = (scope, batch) => `You are an adversarial verifier. For each candidate finding below, try hard to REFUTE it by reading the actual code (and docs under node_modules/next/dist/docs for Next.js claims, if present). Run read-only commands as needed; do not modify files.

${scopeBlock(scope)}

Verdicts:
- "confirmed": you traced the code path and the failure_scenario really happens.
- "plausible": it looks real but depends on something you could not check (config, runtime data, an external service).
- "refuted": the code, a guard elsewhere, the framework, or the scenario's own premise prevents it. Say exactly what prevents it.
Re-rate severity if the original is wrong. Return exactly one verdict per id.

Candidates:
${JSON.stringify(batch.map(f => ({ id: f.id, file: f.file, line: f.line, severity: f.severity, category: f.category, title: f.title, description: f.description, failure_scenario: f.failure_scenario })), null, 2)}`

const criticPrompt = (scope, lensesRun, confirmed, refutedCount) => `You are the completeness critic for a multi-agent code review. Decide what the review has NOT yet covered well enough.

${scopeBlock(scope)}

Lenses already run: ${lensesRun.join(', ')}
Findings that survived verification so far:
${confirmed.length ? confirmed.map(f => `- [${f.severity}] ${f.file}:${f.line} ${f.title}`).join('\n') : '- none'}
Findings refuted so far: ${refutedCount}

Look at the change yourself. Propose at most 3 additional, narrowly targeted reviewers only where a file or failure mode in scope plausibly hides a real defect that no lens above examined (for example: a file nobody's findings touch, a cross-file interaction, a caller of a changed function outside the diff, a config file's effect at runtime). Each prompt must be self-contained and name the files and the failure mode. Return an empty gaps array if coverage is adequate. Do not modify files.`

// Same file and same normalized title => duplicate. Proximity alone is not used because
// two distinct defects (e.g. an auth bypass at line 100 and a SQL injection at line 102)
// would otherwise collapse into one, silently dropping the second from verification.
const isDup = (a, b) =>
  a.file === b.file && norm(a.title) === norm(b.title)

// ---------- Scope ----------
phase('Scope')
const scope = await agent(
  `Work in the git repository at ${REPO}. Determine what a code review should cover. Do not modify files.
${PATHS.length
    ? `Mode "paths": the user asked to review these paths in full: ${JSON.stringify(PATHS)}. Expand directories to their source files (skip node_modules, build output, lockfiles, images, and generated files), and classify each file's area.`
    : `Mode "diff": base ref is "${BASE}". If that ref is missing locally, try "git fetch origin <branch>" for it once; if it still does not resolve, fall back to the merge-base with origin/main or main and say so in notes. List changed files with "git diff --name-status <base>...HEAD" plus any uncommitted changes ("git status --porcelain"); if there are uncommitted changes, set diffCommand to "git diff <base>" (working tree vs base) instead of the three-dot form. Skip lockfiles, images and generated files but mention them in notes.`}
Summarize what the change does from reading it, not from commit messages alone.`,
  { label: 'scope', phase: 'Scope', schema: SCOPE_SCHEMA, effort: 'low' },
)

if (!scope) {
  const msg = `Scope agent returned no result — the review could not be completed (${PATHS.length ? 'paths' : `base ${BASE}`}).`
  log(msg)
  return { scope: null, findings: [], report: msg, error: true }
}

if (!scope.files || scope.files.length === 0) {
  log('Nothing in scope; skipping review.')
  return { scope, findings: [], report: `No files in scope (${PATHS.length ? 'paths' : `base ${BASE}`}).${scope.notes ? ` ${scope.notes}` : ''}` }
}
log(`${scope.files.length} file(s) in scope (${scope.mode}${scope.base ? ` vs ${scope.base}` : ''}).`)

// ---------- Rounds ----------
const all = [] // every deduplicated candidate, with verdict once verified
const lensesRun = []
let lenses = DIMENSIONS.map(d => ({ key: d.key, prompt: d.prompt }))
let nextId = 1
let dryRounds = 0
let round = 0

while (lenses.length && round < MAX_ROUNDS && dryRounds < 2) {
  round++
  phase('Review')
  log(`Round ${round}: ${lenses.length} reviewer(s): ${lenses.map(l => l.key).join(', ')}`)
  const seenTitles = all.map(f => `${f.file}:${f.line} ${f.title}`)

  // Barrier: dedup must see every reviewer's output from this round before verification.
  // Wrap each result with its lens key so a failed agent (null thunk) is identified, not silently dropped.
  const reviewResults = await parallel(lenses.map(l => () =>
    agent(reviewerPrompt(scope, l.prompt, seenTitles), { label: `review:${l.key}`, phase: 'Review', schema: FINDINGS_SCHEMA })
      .then(r => ({ key: l.key, findings: (r && r.findings ? r.findings : []).map(f => ({ ...f, lens: l.key })) })),
  ))
  const failedLenses = lenses.filter((_, i) => reviewResults[i] === null).map(l => l.key)
  if (failedLenses.length) log(`Round ${round}: reviewer(s) failed and were skipped: ${failedLenses.join(', ')}`)
  const raw = reviewResults.filter(Boolean).flatMap(r => r.findings)
  lensesRun.push(...lenses.filter((_, i) => reviewResults[i] !== null).map(l => l.key))

  const fresh = []
  for (const f of raw) {
    if (!f || !f.file || !f.title) continue
    const prior = all.find(x => isDup(x, f)) || fresh.find(x => isDup(x, f))
    if (prior) {
      if (!prior.lenses.includes(f.lens)) prior.lenses.push(f.lens)
      if (prior.verdict === undefined && SEV_RANK[f.severity] < SEV_RANK[prior.severity]) prior.severity = f.severity
      continue
    }
    fresh.push({ ...f, id: `F${nextId++}`, lenses: [f.lens], round })
  }
  log(`Round ${round}: ${raw.length} raw, ${fresh.length} new after dedup.`)

  if (fresh.length) {
    dryRounds = 0
    all.push(...fresh)

    // Batch by file so each verifier reads related code once.
    const byFile = [...fresh].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line))
    const batches = []
    for (let i = 0; i < byFile.length; i += VERIFY_BATCH) batches.push(byFile.slice(i, i + VERIFY_BATCH))

    phase('Verify')
    await pipeline(
      batches,
      (batch, _b, i) => agent(verifyPrompt(scope, batch), { label: `verify:r${round}b${i + 1}`, phase: 'Verify', schema: VERDICTS_SCHEMA, effort: 'high' }),
      (res, batch) => {
        const verdicts = res && res.verdicts ? res.verdicts : []
        for (const f of batch) {
          const v = verdicts.find(x => x.id === f.id)
          if (!v) { f.verdict = 'unverified'; continue }
          f.verdict = v.verdict
          f.verify_reasoning = v.reasoning
          f.evidence = v.evidence || ''
          if (v.severity && SEV_RANK[v.severity] !== undefined) f.severity = v.severity
        }
        return true
      },
    )
    // A verifier that died leaves its batch without verdicts.
    for (const f of fresh) if (f.verdict === undefined) f.verdict = 'unverified'
  } else {
    dryRounds++
  }

  if (round >= MAX_ROUNDS) break

  phase('Critique')
  const surviving = all.filter(f => f.verdict === 'confirmed' || f.verdict === 'plausible')
  const critic = await agent(
    criticPrompt(scope, lensesRun, surviving, all.filter(f => f.verdict === 'refuted').length),
    { label: `critic:r${round}`, phase: 'Critique', schema: CRITIC_SCHEMA },
  )
  lenses = (critic && critic.gaps ? critic.gaps : [])
    .slice(0, 3)
    .filter(g => g && g.prompt)
    .map((g, i) => ({ key: `gap-${round}-${i + 1}-${g.key || 'x'}`, prompt: g.prompt }))
  if (!lenses.length) log('Critic found no remaining gaps.')
}
if (round >= MAX_ROUNDS && lenses.length) log(`Stopped at maxRounds=${MAX_ROUNDS}; ${lenses.length} critic-proposed reviewer(s) not run.`)

// ---------- Report ----------
const VERDICT_RANK = { confirmed: 0, plausible: 1, unverified: 2, refuted: 3 }
const bySeverity = (a, b) =>
  (SEV_RANK[a.severity] - SEV_RANK[b.severity]) || (VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict]) || a.file.localeCompare(b.file) || (a.line - b.line)
const kept = all.filter(f => f.verdict === 'confirmed' || f.verdict === 'plausible').sort(bySeverity)
const unverified = all.filter(f => f.verdict === 'unverified').sort(bySeverity)
const refuted = all.filter(f => f.verdict === 'refuted')

const line = f => `- **[${f.severity}${f.verdict === 'plausible' ? ', plausible' : ''}]** \`${f.file}:${f.line}\` ${f.title} _(lens: ${f.lenses.join(', ')})_\n  - Failure: ${f.failure_scenario}${f.suggested_fix ? `\n  - Fix: ${f.suggested_fix}` : ''}${f.evidence ? `\n  - Evidence: ${f.evidence}` : ''}`

const report = [
  `## Review: ${scope.mode === 'diff' ? `diff vs ${scope.base || BASE}` : `paths ${PATHS.join(', ')}`}`,
  '',
  scope.summary,
  '',
  `${scope.files.length} file(s), ${round} round(s), lenses: ${lensesRun.join(', ')}. ${all.length} candidate(s): ${kept.length} kept, ${refuted.length} refuted, ${unverified.length} unverified.`,
  '',
  '### Findings',
  kept.length ? kept.map(line).join('\n') : '_None survived verification._',
  ...(unverified.length ? ['', '### Unverified (verifier did not return a verdict)', unverified.map(line).join('\n')] : []),
  ...(scope.notes ? ['', `_Scope notes: ${scope.notes}_`] : []),
].join('\n')

return { scope, rounds: round, lensesRun, findings: kept, unverified, refuted, report }
