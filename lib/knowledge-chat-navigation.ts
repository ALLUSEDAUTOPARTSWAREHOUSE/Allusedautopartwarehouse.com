export type KnowledgeChatWorkspace = 'admin' | 'staff'

const collections = [
  { id: 'all', label: 'All guidance' },
  { id: 'faq', label: 'FAQs' },
  { id: 'rebuttal', label: 'Rebuttals' },
  { id: 'history', label: 'History playbooks' },
] as const

/** Internal navigation only. The receiving pages and tools enforce live access. */
export function knowledgeChatNavigation(workspace: KnowledgeChatWorkspace) {
  const base = `/${workspace}/knowledge`
  return {
    sourceUrl: base,
    collections: collections.map(item => ({ ...item, sourceUrl: `${base}?collection=${item.id}`,
      prompt: `Search published AUAPW knowledge using collection "${item.id}" (${item.label}). Ask for my question if needed, search the current permitted articles, then read the exact relevant articles and cite their source links and versions. Distinguish guidance from verified customer or product facts.`,
    })),
    administration: workspace === 'admin' ? [
      { id: 'drafts', label: 'Manage drafts', sourceUrl: `${base}?manage=1`, prompt: 'List the current managed AUAPW knowledge articles and private drafts. Ask me which exact article to review, then read it with the administrator knowledge tool. Label unpublished text as a private draft; do not publish or change it.' },
      { id: 'upload', label: 'Upload complete text', sourceUrl: `${base}?upload=1`, prompt: 'Show me the authorized AUAPW knowledge upload workspace. Explain that I must choose the file, review its complete text and save a private draft there before reviewing publication. Do not claim a file was uploaded or saved from this chat.' },
      { id: 'revisions', label: 'Saved revisions', sourceUrl: `${base}?history=all`, prompt: 'List recorded AUAPW knowledge revisions and their exact article IDs and versions. Ask which saved revision I want to read. Keep historical and private content separate from current published guidance; do not restore or publish anything.' },
    ] : [],
  }
}
