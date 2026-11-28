'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

export const ADMIN_NAV = [
  { href: '/admin/dashboard', label: 'Dashboard', color: 'border-blue-500 text-blue-800 dark:text-blue-300', selected: 'bg-blue-100 dark:bg-blue-950' },
  { href: '/admin/orders', label: 'Orders', color: 'border-amber-500 text-amber-800 dark:text-amber-300', selected: 'bg-amber-100 dark:bg-amber-950' },
  { href: '/admin/quotes', label: 'Quotes', color: 'border-orange-500 text-orange-800 dark:text-orange-300', selected: 'bg-orange-100 dark:bg-orange-950' },
  { href: '/admin/customers', label: 'Customers', color: 'border-cyan-500 text-cyan-800 dark:text-cyan-300', selected: 'bg-cyan-100 dark:bg-cyan-950' },
  { href: '/admin/chats', label: 'Chats', color: 'border-teal-500 text-teal-800 dark:text-teal-300', selected: 'bg-teal-100 dark:bg-teal-950' },
  { href: '/admin/operations-center', label: 'AI Operations Center', color: 'border-fuchsia-500 text-fuchsia-800 dark:text-fuchsia-300', selected: 'bg-fuchsia-100 dark:bg-fuchsia-950' },
  { href: '/admin/ai-chat', label: 'AI assistant', color: 'border-violet-500 text-violet-800 dark:text-violet-300', selected: 'bg-violet-100 dark:bg-violet-950' },
  { href: '/admin/merchant', label: 'Google Feed', color: 'border-emerald-500 text-emerald-800 dark:text-emerald-300', selected: 'bg-emerald-100 dark:bg-emerald-950' },
  { href: '/admin/products', label: 'Products', color: 'border-indigo-500 text-indigo-800 dark:text-indigo-300', selected: 'bg-indigo-100 dark:bg-indigo-950' },
  { href: '/admin/payments', label: 'Payments', color: 'border-lime-500 text-lime-800 dark:text-lime-300', selected: 'bg-lime-100 dark:bg-lime-950' },
  { href: '/admin/team', label: 'Users & access', color: 'border-pink-500 text-pink-800 dark:text-pink-300', selected: 'bg-pink-100 dark:bg-pink-950' },
  { href: '/admin/settings', label: 'Settings', color: 'border-slate-500 text-slate-800 dark:text-slate-300', selected: 'bg-slate-100 dark:bg-slate-950' },
  { href: '/admin/activity', label: 'Activity report', color: 'border-sky-500 text-sky-800 dark:text-sky-300', selected: 'bg-sky-100 dark:bg-sky-950' },
  { href: '/admin/crm', label: 'AI CRM', color: 'border-rose-500 text-rose-800 dark:text-rose-300', selected: 'bg-rose-100 dark:bg-rose-950' },
  { href: '/admin/communications', label: 'Phone & email', color: 'border-zinc-500 text-zinc-800 dark:text-zinc-300', selected: 'bg-zinc-100 dark:bg-zinc-950' },
  { href: '/admin/fulfillment', label: 'Fulfillment', color: 'border-cyan-600 text-cyan-900 dark:text-cyan-200', selected: 'bg-cyan-50 dark:bg-cyan-950' },
  { href: '/admin/work-routing', label: 'Availability & assignment', color: 'border-green-600 text-green-900 dark:text-green-200', selected: 'bg-green-50 dark:bg-green-950' },
  { href: '/admin/marketing', label: 'Marketing & expenses', color: 'border-yellow-600 text-yellow-900 dark:text-yellow-200', selected: 'bg-yellow-50 dark:bg-yellow-950' },
  { href: '/admin/knowledge', label: 'Parts knowledge & AI', color: 'border-purple-600 text-purple-900 dark:text-purple-200', selected: 'bg-purple-50 dark:bg-purple-950' },
  { href: '/admin/order-operations', label: 'Order desk & buying', color: 'border-teal-600 text-teal-900 dark:text-teal-200', selected: 'bg-teal-50 dark:bg-teal-950' },
  { href: '/admin/analytics', label: 'AI Analytics', color: 'border-blue-600 text-blue-900 dark:text-blue-200', selected: 'bg-blue-50 dark:bg-blue-950' },
  { href: '/admin/content-studio', label: 'Content studio', color: 'border-violet-600 text-violet-900 dark:text-violet-200', selected: 'bg-violet-50 dark:bg-violet-950' },
  { href: '/admin/crm-sync', label: 'CRM sync & matching', color: 'border-sky-600 text-sky-900 dark:text-sky-200', selected: 'bg-sky-50 dark:bg-sky-950' },
] as const

type TabPreference = { href: string; label: string; visible: boolean; palette: number }
const STORAGE_KEY = 'auapw-admin-tabs-v1'
const defaults = (): TabPreference[] => ADMIN_NAV.map((tab, palette) => ({ href: tab.href, label: tab.label, visible: true, palette }))

/** Local display preferences never grant access or change the server routes. */
export function AdminNav() {
  const pathname = usePathname()
  const [tabs, setTabs] = useState<TabPreference[]>(defaults)
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
      if (!Array.isArray(saved)) return
      const seen = new Set<string>()
      const valid: TabPreference[] = []
      for (const item of saved) {
        const base = ADMIN_NAV.find(tab => tab.href === item?.href)
        if (!base || seen.has(base.href)) continue
        seen.add(base.href)
        valid.push({ href: base.href, label: typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 32) : base.label,
          visible: base.href === '/admin/settings' || base.href === '/admin/dashboard' || item.visible !== false,
          palette: Number.isInteger(item.palette) && item.palette >= 0 && item.palette < ADMIN_NAV.length ? item.palette : 0 })
      }
      setTabs([...valid, ...defaults().filter(tab => !seen.has(tab.href))])
    } catch { setNotice('Saved tab preferences could not be loaded. Defaults are shown.') }
  }, [])
  function update(index: number, patch: Partial<TabPreference>) {
    setTabs(current => current.map((tab, i) => i === index ? { ...tab, ...patch } : tab))
  }
  function move(index: number, direction: number) {
    setTabs(current => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }
  function save() {
    if (tabs.some(tab => !tab.label.trim())) { setNotice('Every tab needs a label.'); return }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tabs))
      setNotice('Tab preferences saved in this browser.')
      setEditing(false)
    } catch { setNotice('This browser could not save preferences. Changes apply only until reload.') }
  }
  function reset() {
    setTabs(defaults())
    try { localStorage.removeItem(STORAGE_KEY); setNotice('Default tabs restored.') }
    catch { setNotice('Defaults restored for this visit; browser storage could not be cleared.') }
  }
  return <div className="min-w-0">
    <nav aria-label="Admin" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1">
        {tabs.filter(tab => tab.visible || pathname === tab.href || pathname?.startsWith(`${tab.href}/`)).map(tab => {
          const active = pathname === tab.href || pathname?.startsWith(`${tab.href}/`)
          const tone = ADMIN_NAV[tab.palette]
          return <li key={tab.href}><Link prefetch={false} href={tab.href} aria-current={active ? 'page' : undefined}
            className={`block whitespace-nowrap rounded-md border-b-2 px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 ${tone.color} ${active ? `${tone.selected} font-semibold underline underline-offset-4` : 'hover:bg-muted'}`}>
            {tab.label}
          </Link></li>
        })}
      </ul>
    </nav>
    <button type="button" aria-expanded={editing} aria-controls="tab-editor" onClick={() => setEditing(value => !value)} className="mt-1 text-xs text-primary underline">Customize tabs</button>
    {editing && <section id="tab-editor" aria-label="Edit navigation tabs" className="mt-2 max-h-80 overflow-auto rounded-md border bg-card p-3">
      <p className="mb-2 text-xs">Display preferences for this browser only. Dashboard and Settings stay accessible. Hiding a tab does not change permissions.</p>
      {tabs.map((tab, index) => <div key={tab.href} className="mb-2 flex flex-wrap items-center gap-2">
        <label className="text-xs"><input type="checkbox" checked={tab.visible} disabled={tab.href === '/admin/settings' || tab.href === '/admin/dashboard'} onChange={event => update(index, { visible: event.target.checked })} /> Show</label>
        <input aria-label={`Label for ${tab.href}`} maxLength={32} value={tab.label} onChange={event => update(index, { label: event.target.value })} className="w-36 rounded border bg-background px-2 py-1 text-sm" />
        <select aria-label={`Color for ${tab.href}`} value={tab.palette} onChange={event => update(index, { palette: Number(event.target.value) })} className="rounded border bg-background text-sm">
          {['Blue', 'Amber', 'Orange', 'Cyan', 'Teal', 'Fuchsia', 'Violet', 'Emerald', 'Indigo', 'Lime', 'Pink', 'Slate', 'Sky', 'Rose', 'Zinc', 'Cyan deep', 'Green', 'Yellow', 'Purple', 'Teal deep', 'Blue deep', 'Violet deep', 'Sky deep'].map((name, i) => <option key={name} value={i}>{name}</option>)}
        </select>
        <button type="button" aria-label={`Move ${tab.label} earlier`} disabled={index === 0} onClick={() => move(index, -1)} className="rounded border px-2 disabled:opacity-40">↑</button>
        <button type="button" aria-label={`Move ${tab.label} later`} disabled={index === tabs.length - 1} onClick={() => move(index, 1)} className="rounded border px-2 disabled:opacity-40">↓</button>
      </div>)}
      <button type="button" onClick={save} className="rounded bg-primary px-3 py-1 text-primary-foreground">Save tabs</button>
      <button type="button" onClick={reset} className="ml-2 rounded border px-3 py-1">Reset defaults</button>
    </section>}
    <p role="status" className="text-xs">{notice}</p>
  </div>
}
