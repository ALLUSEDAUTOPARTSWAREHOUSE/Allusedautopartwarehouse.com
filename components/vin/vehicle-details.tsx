'use client'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import Link from 'next/link'
import { CAR_MAKES } from '@/lib/data'
import { getPartsSearchUrl } from '@/lib/parts-search-routing'
import type { DecodedVehicle } from '@/lib/vin-policy'

export function VehicleDetails({ vehicle }: { vehicle: DecodedVehicle }) {
  if (!vehicle) return null
  const make = CAR_MAKES.find(value => value.toLowerCase() === vehicle.make.toLowerCase())
  const searchUrl = getPartsSearchUrl({ make, model: vehicle.model, year: String(vehicle.year) })

  return (
    <Card className="p-6">
      <h3 className="text-lg font-semibold text-foreground mb-4">Vehicle Information</h3>
      <p className="mb-3 text-xs text-foreground/70">Source: {vehicle.source} · Checked {new Date(vehicle.checkedAt).toLocaleString()}</p>
      <p role="status" className="mb-4 rounded-lg border border-border p-3 text-sm text-foreground/80">{vehicle.partial ? 'Partial specifications: NHTSA did not provide every field. ' : ''}{vehicle.notice}</p>
      
      <div className="bg-gradient-to-r from-primary/10 to-primary/5 rounded-lg p-4 mb-6">
        <p className="text-3xl font-bold text-foreground">
          {vehicle.year} {vehicle.make} {vehicle.model}
        </p>
        {vehicle.trim && (
          <p className="text-foreground/70 mt-2">{vehicle.trim}</p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6">
        {(
          <div>
            <p className="text-sm font-medium text-foreground/70">Engine</p>
            <p className="text-foreground">{vehicle.engine || 'Not provided by NHTSA'}</p>
          </div>
        )}
        {(
          <div>
            <p className="text-sm font-medium text-foreground/70">Transmission</p>
            <p className="text-foreground">{vehicle.transmission || 'Not provided by NHTSA'}</p>
          </div>
        )}
        {(
          <div>
            <p className="text-sm font-medium text-foreground/70">Body Type</p>
            <p className="text-foreground">{vehicle.body_type || 'Not provided by NHTSA'}</p>
          </div>
        )}
        {(
          <div>
            <p className="text-sm font-medium text-foreground/70">Drive Type</p>
            <p className="text-foreground">{vehicle.drive_type || 'Not provided by NHTSA'}</p>
          </div>
        )}
      </div>

      <div className="flex gap-3">
        <Button asChild className="flex-1">
          <Link href={searchUrl}>
            Browse candidate parts
          </Link>
        </Button>
        <Button variant="outline" className="flex-1" asChild>
          <Link href="/quote">Ask a parts specialist</Link>
        </Button>
      </div>
    </Card>
  )
}
