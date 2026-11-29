import Link from "next/link"
import { notFound } from "next/navigation"
import { getAdminSession } from "@/lib/admin-auth"
import { getOrderByInvoiceToken, getOrderByNumber } from "@/lib/followup"
import { getStaffSession } from "@/lib/staff-auth"
import { pool } from "@/lib/db"
import { getAuthorizedInvoiceShipmentHistory } from "@/lib/fulfillment"
import { ShipmentTimeline } from "@/components/customer/shipment-timeline"
import { OrderInvoice } from "@/components/invoice/order-invoice"
import { PrintInvoiceButton } from "@/components/invoice/print-invoice-button"
import { Button } from "@/components/ui/button"

export const dynamic = "force-dynamic"
export const metadata = { title: "Invoice | AUAPW LLC", robots: { index: false, follow: false } }

export default async function InvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ orderNumber: string }>
  searchParams: Promise<{ t?: string | string[] }>
}) {
  const { orderNumber } = await params
  const { t } = await searchParams
  const token = typeof t === 'string' ? t.trim() : ""

  const [admin, staff] = await Promise.all([getAdminSession(), getStaffSession()])
  async function authorizedOrder() {
    if (token) return getOrderByInvoiceToken(orderNumber, token)
    if (admin) return getOrderByNumber(orderNumber)
    if (!staff || !['sales_agent', 'support_team'].includes(staff.role)) return null
    const allowed = await pool.query(`SELECT o.id FROM public.orders o
      JOIN public.followup_assignments a ON a.record_type='order' AND a.record_id=o.id::text
      JOIN public.staff_members s ON s.id=a.staff_id
      WHERE o.ordernumber=$1 AND a.staff_id=$2 AND s.status='active' AND s.role=$3 AND s.email=$4 LIMIT 1`,
      [orderNumber, staff.id, staff.role, staff.email])
    return allowed.rows[0] ? getOrderByNumber(orderNumber) : null
  }
  const order = await authorizedOrder()

  if (!order) notFound()
  const shipments = await getAuthorizedInvoiceShipmentHistory(order.id).catch(() => null)

  return (
    <main className="min-h-screen bg-zinc-200 py-8 print:bg-white print:py-0">
      <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 print:max-w-none print:px-0">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <p className="text-sm text-zinc-700">AUAPW LLC invoice · {order.orderNumber}</p>
          <div className="flex gap-2">
            <PrintInvoiceButton />
            <Button asChild variant="outline">
              <Link href="/">Back to store</Link>
            </Button>
          </div>
        </div>
        <OrderInvoice order={order} />
        <div className="print:hidden"><ShipmentTimeline history={shipments || []} available={shipments !== null} /></div>
      </div>
    </main>
  )
}
