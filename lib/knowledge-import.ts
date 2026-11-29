import { knowledgeValuesSchema, type KnowledgeMutationResult, type KnowledgeValues } from '@/lib/knowledge-policy'

export const KNOWLEDGE_UPLOAD_MAX_BYTES = 1024 * 1024
export const KNOWLEDGE_UPLOAD_SECTION_SIZE = 12000
export type KnowledgeUploadSection = { requestId: string; values: KnowledgeValues }
export type KnowledgeUpload = { fileName: string; bytes: number; sha256: string; text: string; sections: KnowledgeUploadSection[] }

/** Keep every code point, separator and newline. No CSV/JSON parsing, summarizing or trimming occurs. */
export function splitKnowledgeText(text: string, size = KNOWLEDGE_UPLOAD_SECTION_SIZE): string[] {
  if (!Number.isSafeInteger(size) || size < 2 || size > KNOWLEDGE_UPLOAD_SECTION_SIZE) throw new Error('Choose a supported section size.')
  const sections: string[] = []
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + size)
    if (end < text.length) {
      const paragraph = text.lastIndexOf('\n', end - 1)
      if (paragraph > start + size * 0.7) end = paragraph + 1
      if (text[end - 1] === '\r' && text[end] === '\n') end--
      const code = text.charCodeAt(end - 1)
      if (code >= 0xd800 && code <= 0xdbff) end--
    }
    sections.push(text.slice(start, end)); start = end
  }
  return sections
}
export async function knowledgeTextHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}
export async function prepareKnowledgeUpload(fileName: string, bytes: Uint8Array, settings: Omit<KnowledgeValues, 'content' | 'sourceLabel' | 'summary'>): Promise<KnowledgeUpload> {
  if (!/\.(?:txt|md|csv|json)$/i.test(fileName)) throw new Error('Upload UTF-8 .txt, .md, .csv or .json content. Export Word, PDF or Excel to one of these formats first.')
  if (!bytes.byteLength || bytes.byteLength > KNOWLEDGE_UPLOAD_MAX_BYTES) throw new Error('Choose a non-empty text file up to 1 MiB. Larger files must be divided before upload; nothing is truncated.')
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) } catch { throw new Error('This file is not valid UTF-8. Export it as UTF-8 and try again; no replacement characters were inserted.') }
  if (text.includes('\u0000')) throw new Error('The file contains a null character and may be binary. Export readable UTF-8 text; no characters were removed.')
  if (!text.trim()) throw new Error('The document has no readable content.')
  const chunks = splitKnowledgeText(text), sha256 = await knowledgeTextHash(text)
  if (chunks.join('') !== text || chunks.length > 128) throw new Error('The whole document could not be prepared safely. No partial upload was started.')
  const title = settings.title.trim()
  if (title.length < 2 || title.length > 120) throw new Error('Use an upload title between 2 and 120 characters.')
  const sections = chunks.map((content, index) => ({ requestId: crypto.randomUUID(), values: knowledgeValuesSchema.parse({
    ...settings, title: chunks.length === 1 ? title : `${title} · ${index + 1}/${chunks.length}`, content,
    summary: `Verbatim upload. Section ${index + 1} of ${chunks.length}. Review the full text and source before publication.`,
    sourceLabel: `Upload SHA-256 ${sha256} · section ${index + 1}/${chunks.length}`,
  }) }))
  return { fileName, bytes: bytes.byteLength, sha256, text, sections }
}
/** A network success is insufficient: the acknowledgment must contain this exact request and text. */
export function exactKnowledgeUploadReceipt(value: unknown, section: KnowledgeUploadSection): value is KnowledgeMutationResult {
  if (!value || typeof value !== 'object') return false
  const result = value as KnowledgeMutationResult, document = result.document
  if (result.requestId !== section.requestId || result.intent !== 'create_draft' || typeof result.message !== 'string'
    || !document || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(document.id)
    || document.origin !== 'managed' || document.status !== 'draft' || !/^[a-f0-9]{64}$/.test(document.version)
    || typeof document.updatedAt !== 'string' || document.publishedAt !== null) return false
  const draft = knowledgeValuesSchema.safeParse(document.draft), saved = knowledgeValuesSchema.safeParse(document.values)
  return draft.success && saved.success && JSON.stringify(draft.data) === JSON.stringify(section.values) && JSON.stringify(saved.data) === JSON.stringify(section.values)
}
