const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const jsx = (type, props) => ({ type, props: props || {} })

function compile(path, modules) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '..', path), 'utf8'), {
    fileName: path,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  new Function('require', 'module', 'exports', code)(name => {
    if (!(name in modules)) throw new Error(`Unexpected import ${name}`)
    return modules[name]
  }, module, module.exports)
  return module.exports
}

function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.props?.children, type)]
}

function text(tree, visibleOnly = false) {
  if (Array.isArray(tree)) return tree.map(node => text(node, visibleOnly)).join(' ').replace(/\s+/g, ' ')
  if (tree == null || typeof tree === 'boolean') return ''
  if (typeof tree !== 'object') return String(tree)
  if (visibleOnly && tree.props?.hidden) return ''
  return text(tree.props?.children, visibleOnly)
}

const sitePolicy = compile('lib/site-policy.ts', {})
const loadGuidance = policy => compile('lib/product-policy-guidance.ts', { '@/lib/site-policy': policy })
const guidance = loadGuidance(sitePolicy)

function components(policyGuidance = guidance) {
  let expanded = null
  const shared = {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'next/link': { __esModule: true, default: 'Link' },
    'lucide-react': Object.fromEntries(['ChevronDown', 'Truck', 'Clock', 'DollarSign', 'Package', 'MapPin', 'Shield'].map(name => [name, name])),
    '@/lib/product-policy-guidance': policyGuidance,
  }
  const faq = compile('components/products/product-faq.tsx', {
    ...shared,
    react: { useId: () => 'policy-faq-test', useState: () => [expanded, next => { expanded = typeof next === 'function' ? next(expanded) : next }] },
    '@/components/ui/button': { Button: 'Button' },
  })
  const shipping = compile('components/products/shipping-info.tsx', {
    ...shared,
    '@/components/ui/card': Object.fromEntries(['Card', 'CardContent', 'CardDescription', 'CardHeader', 'CardTitle'].map(name => [name, name])),
  })
  return { faq: productType => faq.ProductFAQ({ productType }), shipping: () => shipping.ShippingInfo() }
}

test('all product categories use the same conditional return and warranty summaries', () => {
  for (const category of ['engine', 'USED ENGINES', 'transmission', 'Automatic Transmission', 'headlight']) {
    const items = guidance.getProductHelp(category)
    const returns = items.find(item => item.question === 'What return window should I review?')
    const warranty = items.find(item => item.question === 'Which warranty terms apply?')
    assert.ok(returns.answer.includes(sitePolicy.RETURNS.window), category)
    assert.ok(warranty.answer.includes(sitePolicy.WARRANTY_SUMMARY), category)
    assert.match(returns.answer, /eligibility/i)
    assert.match(warranty.answer, /eligibility, exclusions and claim steps/)
    assert.equal(returns.link.href, '/return-policy')
    assert.equal(warranty.link.href, '/return-policy')
  }
})

test('rendered help derives shared labels while declining disputed timing and remedy constants', () => {
  const changed = loadGuidance({
    ...sitePolicy,
    PHONE_DISPLAY: 'Test policy phone', PHONE_HREF: 'tel:+15555550100',
    RETURNS: { ...sitePolicy.RETURNS, window: 'Test approved return window' },
    WARRANTY_SUMMARY: 'Test approved warranty summary',
    SHIPPING: { ...sitePolicy.SHIPPING, price: 325, label: 'Test approved per-part shipping', dispatch: 'Unresolved dispatch promise', transit: 'Unresolved transit promise', damage: 'Unresolved damage promise' },
  })
  const ui = components(changed)
  const faqText = text(ui.faq('engine'))
  const shippingText = text(ui.shipping())
  for (const rendered of [faqText, shippingText]) {
    assert.ok(rendered.includes('Test approved return window'))
    assert.ok(rendered.includes('Test approved warranty summary'))
    assert.ok(rendered.includes('Test policy phone'))
    assert.doesNotMatch(rendered, /Unresolved (dispatch|transit|damage) promise/)
  }
  assert.ok(shippingText.includes('$325'))
  assert.ok(shippingText.includes('Test approved per-part shipping'))
  assert.ok(nodes(ui.faq('engine'), 'a').some(node => node.props.href === 'tel:+15555550100'))
})

test('engine and transmission help asks for exact-unit evidence rather than inventing condition or fitment', () => {
  const engine = guidance.getProductHelp('Used Engines')
  const transmission = guidance.getProductHelp('Automatic Transmission')
  for (const items of [engine, transmission]) {
    assert.ok(items.some(item => item.answer === guidance.PRODUCT_POLICY_GUIDANCE.inspection))
    assert.match(items[0].answer, /not a confirmed match/)
  }
  assert.ok(engine.some(item => item.answer === guidance.PRODUCT_POLICY_GUIDANCE.mileage))
  assert.ok(engine.some(item => item.answer === guidance.PRODUCT_POLICY_GUIDANCE.core))
  assert.ok(transmission.some(item => item.answer === guidance.PRODUCT_POLICY_GUIDANCE.freightCoverage))
})

test('FAQ controls open and close the associated answer with accurate accessible state', () => {
  const ui = components()
  let tree = ui.faq('engine')
  let buttons = nodes(tree, 'button')
  assert.ok(buttons.every(node => node.props.type === 'button' && node.props['aria-expanded'] === false))
  assert.doesNotMatch(text(tree, true), /similar title, image or vehicle model alone/)
  buttons[0].props.onClick()
  tree = ui.faq('engine')
  buttons = nodes(tree, 'button')
  const answer = nodes(tree, 'div').find(node => node.props.id === buttons[0].props['aria-controls'])
  assert.equal(buttons[0].props['aria-expanded'], true)
  assert.equal(answer.props.hidden, false)
  assert.equal(answer.props['aria-labelledby'], buttons[0].props.id)
  assert.match(text(tree, true), /similar title, image or vehicle model alone/)
  buttons[1].props.onClick()
  tree = ui.faq('engine')
  buttons = nodes(tree, 'button')
  assert.equal(buttons[0].props['aria-expanded'], false)
  assert.equal(buttons[1].props['aria-expanded'], true)
  buttons[1].props.onClick()
  assert.ok(nodes(ui.faq('engine'), 'button').every(node => node.props['aria-expanded'] === false))
})

test('shipping help distinguishes fixed-price checkout from reservations and offers internal policy paths', () => {
  const ui = components()
  const tree = ui.shipping()
  assert.match(text(tree), /Applies to fixed-price purchases/)
  assert.match(text(tree), /Quote-only reservations have a separate delivery selection/)
  assert.ok(text(tree).includes(guidance.PRODUCT_POLICY_GUIDANCE.deliveryEstimate))
  assert.ok(text(tree).includes(guidance.PRODUCT_POLICY_GUIDANCE.tracking))
  for (const surface of [tree, ui.faq('engine'), ui.faq('transmission'), ui.faq('headlight')]) {
    const links = nodes(surface, 'Link')
    assert.ok(links.some(node => node.props.href === '/shipping-policy'))
    assert.ok(links.some(node => node.props.href === '/return-policy'))
    assert.ok(links.some(node => node.props.href === '/contact'))
    assert.ok(links.every(node => node.props.href.startsWith('/') && !node.props.href.startsWith('//') && !node.props.target))
  }
})

test('actual rendered product help omits the conflicting delivery, insurance and remedy promises', () => {
  const ui = components()
  const rendered = [ui.shipping(), ui.faq('engine'), ui.faq('transmission'), ui.faq('other')].map(tree => text(tree)).join(' ')
  for (const promise of [
    /14[ -]day|14 days/i,
    /3[–-]5|3[–-]7|7[–-]14/i,
    /\$2 million|48 hours|within 1 hour|24\/7/i,
    /no questions asked|money-back guarantee|free return shipping|return shipping is free/i,
    /all engines undergo|each transmission is pressure tested|test-driven/i,
    /0[–-]80k|80k[–-]150k|150k\+/i,
  ]) assert.doesNotMatch(rendered, promise)
})
