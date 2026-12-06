import 'server-only'
import { normalizeVin, type VinDecodeResult } from '@/lib/vin-policy'

export class VinDecodeError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message); this.name = 'VinDecodeError' }
}
const MAX_RESPONSE_BYTES = 64 * 1024
const SOURCE_NOTICE = 'NHTSA manufacturer-reported vehicle data. Missing values are unknown. Confirm the exact component code and vehicle configuration with your supplier or installer; VIN decoding does not confirm part compatibility.'
const unavailable = () => new VinDecodeError('NHTSA vehicle information is temporarily unavailable. Try again later or request help with your vehicle details.', 503, 'VIN_PROVIDER_UNAVAILABLE')
const invalidResponse = () => new VinDecodeError('NHTSA returned vehicle information that could not be verified. No vehicle details were substituted.', 502, 'VIN_PROVIDER_INVALID')

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) throw invalidResponse()
  const length = response.headers.get('content-length')
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_RESPONSE_BYTES)) {
    await response.body?.cancel().catch(() => undefined)
    throw invalidResponse()
  }
  const reader = response.body?.getReader()
  if (!reader) throw invalidResponse()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let raw = '', size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); throw invalidResponse() }
      raw += decoder.decode(value, { stream: true })
    }
    raw += decoder.decode()
    return JSON.parse(raw)
  } catch (error) {
    if (error instanceof VinDecodeError) throw error
    throw invalidResponse()
  } finally { reader.releaseLock() }
}
function text(value: unknown, max = 120): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f]/.test(value)) throw invalidResponse()
  const trimmed = value.trim()
  return !trimmed || /^(?:not applicable|not available|unknown|n\/a)$/i.test(trimmed) ? null : trimmed
}

export function createVinDecoder(deps: { fetcher?: typeof fetch; now?: () => Date; timeoutMs?: number } = {}) {
  const fetcher = deps.fetcher || fetch, now = deps.now || (() => new Date())
  const timeoutMs = Math.max(1, Math.min(deps.timeoutMs || 8000, 8000))
  return async function decodeVin(rawVin: unknown, signal?: AbortSignal): Promise<VinDecodeResult> {
    const vin = normalizeVin(rawVin)
    if (!vin) throw new VinDecodeError('Enter a 17-character VIN using letters and numbers, without I, O or Q.', 400, 'INVALID_VIN')
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) controller.abort()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      // Fixed official host, no configurable URL, redirect, retry or VIN guess.
      const response = await fetcher(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`, {
        method: 'GET', headers: { accept: 'application/json' }, cache: 'no-store', redirect: 'error', signal: controller.signal,
      })
      if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw unavailable() }
      const payload = await boundedJson(response)
      if (!payload || typeof payload !== 'object' || !('Results' in payload) || !Array.isArray(payload.Results) || payload.Results.length !== 1) throw invalidResponse()
      const row = payload.Results[0]
      if (!row || typeof row !== 'object' || Array.isArray(row) || row.VIN !== vin) throw invalidResponse()
      const code = text(row.ErrorCode, 60)
      if (!code || !/^\d+(?:\s*,\s*\d+)*$/.test(code)) throw invalidResponse()
      if (code.split(',').some(value => value.trim() !== '0')) throw new VinDecodeError('NHTSA reported an incomplete or invalid VIN decode. Check the VIN against the vehicle and ask a specialist to verify its details; no complete vehicle match is confirmed.', 422, 'VIN_PARTIAL')
      const make = text(row.Make), model = text(row.Model), yearText = text(row.ModelYear, 4), checkedAt = now()
      const year = Number(yearText)
      if (!make || !model || !yearText || !/^\d{4}$/.test(yearText) || year < 1981 || year > checkedAt.getUTCFullYear() + 2) {
        throw new VinDecodeError('NHTSA did not return a complete year, make and model for this VIN. Request help with the vehicle details; no complete vehicle match is confirmed.', 422, 'VIN_PARTIAL')
      }
      const engineModel = text(row.EngineModel), displacement = text(row.DisplacementL, 24), cylinders = text(row.EngineCylinders, 12), configuration = text(row.EngineConfiguration)
      if (displacement && (!/^\d+(?:\.\d+)?$/.test(displacement) || Number(displacement) <= 0 || Number(displacement) > 100)) throw invalidResponse()
      if (cylinders && (!/^\d+$/.test(cylinders) || Number(cylinders) < 1 || Number(cylinders) > 32)) throw invalidResponse()
      const vehicle = {
        year, make, model, trim: text(row.Trim),
        engine: [engineModel, displacement ? `${displacement} L` : null, cylinders ? `${cylinders} cylinders` : null, configuration].filter(Boolean).join(' · ') || null,
        transmission: text(row.TransmissionStyle), body_type: text(row.BodyClass), drive_type: text(row.DriveType),
        source: 'NHTSA vPIC' as const, checkedAt: checkedAt.toISOString(), partial: false, notice: SOURCE_NOTICE,
      }
      vehicle.partial = [vehicle.trim, vehicle.engine, vehicle.transmission, vehicle.body_type, vehicle.drive_type].some(value => value === null)
      return { vin, vehicle, decoded: true, partial: vehicle.partial }
    } catch (error) {
      if (controller.signal.aborted) throw new VinDecodeError('The NHTSA VIN lookup timed out or was cancelled. No vehicle match was confirmed. Try again when ready.', 503, 'VIN_LOOKUP_INTERRUPTED')
      if (error instanceof VinDecodeError) throw error
      throw unavailable()
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
  }
}

export const decodeVin = createVinDecoder()
