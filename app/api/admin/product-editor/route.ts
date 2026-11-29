import { revalidatePath } from 'next/cache'
import { getAdminSession } from '@/lib/admin-auth'
import { getProductEditor, mutateProductEditor } from '@/lib/product-editor'
import { productEditorFailure, productEditorHeaders, readProductEditorBody } from '@/lib/product-editor-http'

export async function GET(request: Request) {
  try {
    const search = new URL(request.url).searchParams
    const target = search.get('kind') === 'listing' ? { kind: 'listing', id: search.get('id') } : { kind: search.get('kind'), brand: search.get('brand'), slug: search.get('slug') }
    return Response.json({ document: await getProductEditor(target) }, { headers: productEditorHeaders })
  } catch (error) { return productEditorFailure(error) }
}
export async function POST(request: Request) {
  try {
    if (!await getAdminSession()) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: productEditorHeaders })
    const input = await readProductEditorBody(request)
    const result = await mutateProductEditor(input)
    // Database changes have committed. Revalidation is safe to repeat after a lost acknowledgment.
    revalidatePath('/admin/products'); revalidatePath('/admin/inventory'); revalidatePath('/admin/merchant')
    if (input && typeof input === 'object' && 'intent' in input && input.intent !== 'save_draft') {
      const publicPath = result.document.publication.publicPath
      if (publicPath) revalidatePath(publicPath)
      revalidatePath('/brands', 'layout'); revalidatePath('/search')
      revalidatePath('/feeds/google-shopping.xml'); revalidatePath('/products/[slug]', 'page'); revalidatePath('/product/[id]', 'page')
    }
    return Response.json(result, { headers: productEditorHeaders })
  } catch (error) { return productEditorFailure(error) }
}
