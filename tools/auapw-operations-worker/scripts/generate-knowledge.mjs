import { readFile, writeFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repository = path.resolve(root, '../..')
const source = await readFile(path.join(repository, 'lib/knowledge-starters.ts'), 'utf8')
const policy = await readFile(path.join(repository, 'lib/knowledge-policy.ts'), 'utf8')
const module = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source, { mode: 'strip' })).toString('base64')}`)
const starters = module.KNOWLEDGE_STARTERS
const labelSource = policy.match(/export const KNOWLEDGE_CATEGORY_LABELS[^=]*=\s*(\{[\s\S]*?\n\})/)?.[1]
if (!labelSource) throw new Error('Knowledge category labels could not be read from the canonical policy.')
const categories = Function(`"use strict"; return (${labelSource})`)()
const roles = [...new Set(starters.flatMap(item => item.audience))]
if (!Array.isArray(starters) || starters.length < 100 || new Set(starters.map(item => item.id)).size !== starters.length
  || starters.some(item => !Object.hasOwn(categories, item.category) || typeof item.content !== 'string' || !item.content.length || item.content.length > 24000)) throw new Error('Canonical knowledge source validation failed.')
const sha = createHash('sha256').update(source).digest('hex')
await writeFile(path.join(root, 'src/knowledge-data.js'), `// Generated from lib/knowledge-starters.ts. Do not hand-edit or add customer data.\nexport const KNOWLEDGE_SOURCE_SHA256 = ${JSON.stringify(sha)};\nexport const KNOWLEDGE_CATEGORIES = ${JSON.stringify(categories, null, 2)};\nexport const KNOWLEDGE_ROLES = ${JSON.stringify(roles)};\nexport const KNOWLEDGE_STARTERS = ${JSON.stringify(starters, null, 2)};\n`)
console.log(`Prepared ${starters.length} canonical knowledge articles across ${Object.keys(categories).length} categories.`)
