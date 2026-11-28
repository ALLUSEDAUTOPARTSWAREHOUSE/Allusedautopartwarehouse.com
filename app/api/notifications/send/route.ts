import { isSameOriginRequest } from '@/lib/request-origin'
import { NextRequest, NextResponse } from 'next/server'
import { sendNotification } from '@/lib/notifications'
import { getAdminSession } from '@/lib/admin-auth'

export async function POST(request: NextRequest) {
  try {
    if (!await getAdminSession()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 })

    const body = await request.json()
    const { type, recipient, subject, data, sendEmail, sendTeams, priority } = body

    if (!type || !recipient || !data) {
      return NextResponse.json(
        { error: 'Missing required fields: type, recipient, data' },
        { status: 400 }
      )
    }

    // Send notification
    const result = await sendNotification({
      type,
      recipient,
      subject: subject || 'AUAPW Notification',
      data,
      priority,
      sendEmail,
      sendTeams,
    })

    return NextResponse.json({
      success: true,
      message: `${type} notification sent`,
      result,
    })
  } catch (error) {
    console.error('[v0] Notification API error:', error)
    return NextResponse.json(
      { error: 'Failed to send notification' },
      { status: 500 }
    )
  }
}
