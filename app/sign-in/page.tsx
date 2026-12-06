import { getSessionCookie } from 'better-auth/cookies'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { AuthForm } from '@/components/auth-form'

function safeRedirect(value: string | undefined) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes(String.fromCharCode(92))) return '/customer/dashboard'
  const path = value.split(/[?#]/, 1)[0]
  if (path.split('/').some((part) => part === '.' || part === '..')) return '/'
  return value
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ redirectTo?: string }> }) {
  const params = await searchParams
  const target = safeRedirect(params.redirectTo)
  const requestHeaders = await headers()
  // The app uses BetterAuth's default session cookie names. A cookie only
  // triggers verification; its presence is never evidence of a valid session.
  const session = getSessionCookie(requestHeaders)
    ? await (await import('@/lib/auth')).auth.api.getSession({ headers: requestHeaders })
    : null
  if (session?.user) redirect(target)
  return (
    <AuthForm
      mode="sign-in"
      redirectTo={target}
      googleEnabled={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}
    />
  )
}
