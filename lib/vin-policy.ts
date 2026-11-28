/** NHTSA identification data is evidence about a vehicle, not part interchange. */
export type DecodedVehicle = {
  year: number; make: string; model: string; trim: string | null; engine: string | null;
  transmission: string | null; body_type: string | null; drive_type: string | null;
  source: 'NHTSA vPIC'; checkedAt: string; partial: boolean; notice: string
}
export type VinDecodeResult = { vin: string; decoded: true; partial: boolean; vehicle: DecodedVehicle }
export const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/
export function normalizeVin(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 40) return null
  const vin = value.trim().toUpperCase()
  return VIN_PATTERN.test(vin) ? vin : null
}
