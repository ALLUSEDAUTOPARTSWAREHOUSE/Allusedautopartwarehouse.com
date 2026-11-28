'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { AnalyticsReport } from '@/lib/admin-analytics-policy'
import { AnalyticsRequestError, readAnalyticsReport, type AnalyticsDays } from '@/components/admin/analytics-data'

export function useAnalyticsReport(days: AnalyticsDays) {
  const [report, setReport] = useState<AnalyticsReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<AnalyticsRequestError | null>(null)
  const request = useRef<AbortController | null>(null)

  const refresh = useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError(null)
    setReport(previous => previous?.window.days === days ? previous : null)
    try {
      const next = await readAnalyticsReport(days, controller.signal)
      if (!controller.signal.aborted) setReport(next)
    } catch (failure) {
      if (!controller.signal.aborted) {
        const problem = failure instanceof AnalyticsRequestError ? failure : new AnalyticsRequestError('The analytics connection failed. Previously read figures may be stale.')
        if (problem.status === 401 || problem.status === 403) setReport(null)
        setError(problem)
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false)
      if (request.current === controller) request.current = null
    }
  }, [days])

  useEffect(() => {
    void refresh()
    const refreshVisible = () => { if (document.visibilityState === 'visible' && !request.current) void refresh() }
    const timer = setInterval(refreshVisible, 60_000)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      request.current?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisible)
    }
  }, [refresh])

  return { report: report?.window.days === days ? report : null, loading, error, refresh }
}
