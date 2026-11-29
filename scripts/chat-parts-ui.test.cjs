const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

const jsx = (type, props) => ({ type, props: props || {} })
const part = {
  name: 'Current Acura engine', year: '2018', model: 'MDX', brandLabel: 'Acura',
  category: 'engine', price: 1200, url: '/brands/acura/current-engine',
  warranty: '90 days', shipping: '$240 per part', availability: 'Out of stock', compatibility: '',
}
const data = () => ({ hits: [part], popular: [part], brands: [{ label: 'Acura', slug: 'acura', count: 1, url: '/brands/acura' }], source: 'published_catalog', checkedAt: '2026-11-28T01:00:00.000Z' })
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ')
  if (tree == null || typeof tree === 'boolean') return ''
  return typeof tree === 'object' ? text(tree.props?.children) : String(tree)
}
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.props?.children, type)]
}
function fixture() {
  const slots = [], requests = [], quotes = []
  let cursor = 0, fetcher, retryCount = 0
  const state = { data: data(), error: undefined, isLoading: false, isValidating: false, mutate: async () => { retryCount++ } }
  const react = { useState(value) { const index = cursor++; if (!(index in slots)) slots[index] = value; return [slots[index], next => { slots[index] = next }] } }
  const dependencies = { react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'next/link': { default: 'Link' }, swr: { default: (_url, handler) => { fetcher = handler; return state } } }
  const file = 'components/chat/chat-parts-panel.tsx'
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } })
  const module = { exports: {} }
  let response = Response.json(data())
  new Function('require', 'module', 'exports', 'fetch', outputText)(name => dependencies[name], module, module.exports, async (url, options) => { requests.push({ url, options }); return response })
  const render = () => { cursor = 0; return module.exports.ChatPartsPanel({ onQuote: value => quotes.push(value) }) }
  return {
    state, requests, quotes, render, retries: () => retryCount,
    async fetch(result) { response = result; render(); return fetcher('/api/chat/parts?q=engine') },
    search(query) { nodes(render(), 'input')[0].props.onChange({ target: { value: query } }); nodes(render(), 'form')[0].props.onSubmit({ preventDefault() {} }) },
    click(label) { const button = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(button, label); button.props.onClick() },
  }
}

test('parts panel accepts only current verified responses and converts HTTP or malformed data into a safe error', async () => {
  const ui = fixture()
  assert.deepEqual(await ui.fetch(Response.json(data())), data())
  assert.equal(ui.requests[0].options.cache, 'no-store')
  for (const response of [
    Response.json({ error: 'private database credentials' }, { status: 503 }),
    Response.json({ hits: [], popular: [], brands: [] }),
    Response.json({ ...data(), checkedAt: 'not a timestamp' }),
    Response.json({ ...data(), popular: null }),
    Response.json({ ...data(), popular: [null] }),
    Response.json({ ...data(), brands: [{ label: 'Acura' }] }),
  ]) {
    await assert.rejects(ui.fetch(response), error => error.message === 'Current catalog unavailable.')
  }
})

test('failed revalidation hides retained product cards and brand chips without claiming there are no matches', () => {
  const ui = fixture()
  ui.state.error = new Error('private failure detail')
  const tree = ui.render(), content = text(tree)
  assert.match(content, /Current parts availability could not be verified/)
  assert.doesNotMatch(content, /Current Acura engine|Shop by brand|No exact matches|private failure detail/)
  assert.equal(nodes(tree, 'li').length, 0)
  assert.ok(nodes(tree, 'div').some(node => node.props.role === 'alert'))
  ui.click('Request a quote')
  assert.deepEqual(ui.quotes, [''])
})

test('a new loading search suppresses previous cards, while a verified empty result shows the empty state', () => {
  const ui = fixture()
  ui.search('unmatched engine')
  ui.state.isLoading = true
  assert.match(text(ui.render()), /Loading parts/)
  assert.doesNotMatch(text(ui.render()), /Current Acura engine|No exact matches/)
  ui.state.isLoading = false
  ui.state.data = { ...data(), hits: [] }
  assert.match(text(ui.render()), /No exact matches/)
  assert.doesNotMatch(text(ui.render()), /could not be verified/)
})

test('published browse cards use the current label and the supplied availability, with exact product links', () => {
  const ui = fixture(), tree = ui.render()
  assert.match(text(tree), /Current published parts/)
  assert.match(text(tree), /Out of stock/)
  assert.doesNotMatch(text(tree), /Popular|in stock/)
  assert.ok(nodes(tree, 'Link').some(node => node.props.href === part.url))
})

test('retry rechecks the current request and a successful response restores the visible cards', async () => {
  const ui = fixture()
  ui.state.error = new Error('unavailable')
  ui.click('Try again')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(ui.retries(), 1)
  ui.state.isValidating = true
  assert.equal(nodes(ui.render(), 'button').find(node => text(node) === 'Checking…').props.disabled, true)
  ui.state.isValidating = false
  ui.state.error = undefined
  assert.match(text(ui.render()), /Current Acura engine/)
  assert.doesNotMatch(text(ui.render()), /could not be verified/)
})

test('quote buttons preserve engine/transmission categories and use the general form for other published parts', () => {
  for (const [category, expected] of [['engine', 'Engine'], ['transmission', 'Transmission'], ['body', ''], ['', '']]) {
    const ui = fixture()
    ui.state.data = { ...data(), popular: [{ ...part, category }] }
    ui.click('Get a quote')
    assert.deepEqual(ui.quotes, [expected])
  }
})
