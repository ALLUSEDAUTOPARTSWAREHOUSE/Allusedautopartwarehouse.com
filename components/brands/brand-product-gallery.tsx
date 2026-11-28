'use client'

import { useState } from 'react'
import Image from 'next/image'
import { Badge } from '@/components/ui/badge'
import { BrandProductImage } from '@/components/brands/brand-product-image'

type Props = {
  images: string[]; src: string; generatedSrc: string; fallbackSrc: string; illustrative: boolean;
  name: string; sku: string; brand: string; year: string; model: string; category: string;
  availability: 'in_stock' | 'out_of_stock' | 'backorder'
}
export function BrandProductGallery(props: Props) {
  const [selected, setSelected] = useState(0)
  const gallery = [...new Set([props.src, ...props.images])].filter(Boolean).slice(0, 8)
  const index = selected < gallery.length ? selected : 0
  const src = gallery[index] || props.src
  const illustrative = index === 0 ? props.illustrative : src.startsWith('/product-images/') || src.includes('/api/product-image/')
  return (
    <div className="w-full space-y-3 lg:sticky lg:top-28">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-border/40 bg-muted shadow-lg">
        <BrandProductImage key={src} src={src} generatedSrc={props.generatedSrc} illustrative={illustrative} fallbackSrc={props.fallbackSrc} alt={`${props.name}${gallery.length > 1 ? ` — image ${index + 1} of ${gallery.length}` : ''}`} sku={props.sku} brand={props.brand} year={props.year} model={props.model} category={props.category} priority />
        <Badge className="absolute left-4 top-4 capitalize">{props.category || 'Part'}</Badge>
        <Badge className="absolute right-4 top-4" variant={props.availability === 'out_of_stock' ? 'secondary' : 'default'}>
          {props.availability === 'out_of_stock' ? 'Out of Stock' : props.availability === 'backorder' ? 'Backorder' : 'In Stock'}
        </Badge>
      </div>
      {gallery.length > 1 && <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Product images">
        {gallery.map((image, imageIndex) => <button key={image} type="button" onClick={() => setSelected(imageIndex)} aria-label={`View product image ${imageIndex + 1}`} aria-pressed={index === imageIndex} className={`relative h-20 w-24 shrink-0 overflow-hidden rounded-lg border-2 ${index === imageIndex ? 'border-primary' : 'border-border'}`}>
          <Image src={image} alt="" fill unoptimized sizes="96px" className="object-cover" />
        </button>)}
      </div>}
    </div>
  )
}
