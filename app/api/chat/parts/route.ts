import { NextRequest, NextResponse } from 'next/server'
import { getPublicChatCatalog } from '@/lib/public-chat-catalog'

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }

export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams.get("q")?.trim().slice(0, 120) ?? ""
  const make = req.nextUrl.searchParams.get("make")?.trim().slice(0, 60) ?? ""
  const categoryParam = req.nextUrl.searchParams.get("category")?.trim().toLowerCase() ?? ""
  const category = categoryParam === "engine" || categoryParam === "transmission" ? categoryParam : undefined

  try {
    return NextResponse.json(await getPublicChatCatalog({ query, make, category }), { headers })
  } catch {
    return NextResponse.json({ error: 'The current published catalog could not be verified. Please try again.', code: 'CATALOG_UNAVAILABLE' }, { status: 503, headers })
  }
}
