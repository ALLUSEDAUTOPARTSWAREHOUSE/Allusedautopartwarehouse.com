import { revalidatePath } from 'next/cache'
import { getOrderOperationsDetail, getOrderOperationsIndex, mutateOrderOperations, requireOrderOperationsAccess, OrderOperationsError } from '@/lib/order-operations'
import { orderOperationsFailure, orderOperationsHeaders, orderOperationsQuery, readOrderOperationsBody } from '@/lib/order-operations-http'
import { scheduleOrderOperationsRouting } from '@/lib/order-operations-schedule'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams
    if (params.has('orderId')) {
      if (params.size !== 1) throw new OrderOperationsError('Open one exact order without additional filters.')
      return Response.json(await getOrderOperationsDetail(params.get('orderId') || ''), { headers: orderOperationsHeaders })
    }
    return Response.json(await getOrderOperationsIndex(orderOperationsQuery(params)), { headers: orderOperationsHeaders })
  } catch (error) { return orderOperationsFailure(error) }
}

export async function POST(request: Request) {
  try {
    await requireOrderOperationsAccess()
    const input = await readOrderOperationsBody(request)
    const receipt = await mutateOrderOperations(input)
    // The mutation has committed. Cache/assignment maintenance cannot roll it back or imply it failed.
    try {
      revalidatePath('/admin/order-operations'); revalidatePath('/staff/operations')
      if (receipt.orderId) { revalidatePath(`/admin/order-operations/${receipt.orderId}`); revalidatePath(`/staff/operations/${receipt.orderId}`) }
    } catch { console.warn('[order-operations] Saved operation; page refresh is required.') }
    scheduleOrderOperationsRouting()
    return Response.json(receipt, { headers: orderOperationsHeaders })
  } catch (error) { return orderOperationsFailure(error) }
}
