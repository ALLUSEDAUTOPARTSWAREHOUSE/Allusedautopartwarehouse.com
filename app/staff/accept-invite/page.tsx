'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { readStaffInvitationLink } from '@/lib/staff-invitation-link'

function AcceptInviteForm() {
  const [link, setLink] = useState<{ token: string; staffId: string } | null>(null)
  const captured = useRef(false)
  const inFlight = useRef(false)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  useEffect(() => {
    if (captured.current) return
    captured.current = true
    const details = readStaffInvitationLink(window.location.href)
    window.history.replaceState(window.history.state, '', details.cleanUrl)
    // Initial browser URL hydration is the one external source for this state.
    setLink({ token: details.token, staffId: details.staffId })
  }, [])

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (inFlight.current || !link?.token || !link.staffId) return
    setError(null)
    if (password.length < 12 || password.length > 256) {
      setError('Choose a password between 12 and 256 characters.')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setIsSaving(true)
    inFlight.current = true
    try {
      const res = await fetch('/api/staff/accept-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ token: link.token, staffId: link.staffId, password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.success !== true) {
        setError(data.error ?? 'Unable to activate your account.')
        return
      }
      setDone(true)
      setPassword(''); setConfirm(''); setLink(null)
    } catch {
      setError('The result was not received. Try signing in with the password you just chose. If it does not work, retry this setup once; a completed link cannot be used again.')
    } finally {
      setIsSaving(false)
      inFlight.current = false
    }
  }

  if (!link && !done) return <p className="text-sm text-muted-foreground">Loading your invitation…</p>
  if ((!link?.token || !link.staffId) && !done) {
    return (
      <p className="text-sm text-destructive">
        This invitation link is invalid. Ask your administrator to send a new invitation.
      </p>
    )
  }

  if (done) {
    return (
      <div className="space-y-4 text-center">
        <h1 className="text-xl font-bold text-foreground">Your account is ready</h1>
        <p className="text-sm text-muted-foreground">Your password has been set. You can now sign in to the team portal.</p>
        <Link href="/staff/login" className="inline-flex rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90">
          Go to staff login
        </Link>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-foreground">Welcome to the team</h1>
        <p className="mt-1 text-sm text-muted-foreground">Set your password to activate your AUAPW team portal account.</p>
      </div>
      {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      <div className="space-y-1.5">
        <label htmlFor="password" className="text-sm font-medium">New password</label>
        <Input id="password" type="password" autoComplete="new-password" minLength={12} maxLength={256}
          placeholder="At least 12 characters" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="confirm" className="text-sm font-medium">Confirm password</label>
        <Input id="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={256}
          placeholder="Repeat your password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
      </div>
      <Button type="submit" className="w-full" disabled={isSaving}>
        {isSaving ? 'Activating…' : 'Set password and activate account'}
      </Button>
    </form>
  )
}

export default function AcceptInvitePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-8">
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
          <AcceptInviteForm />
        </Suspense>
      </div>
    </main>
  )
}
