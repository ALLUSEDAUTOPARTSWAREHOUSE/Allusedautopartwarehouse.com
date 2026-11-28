# Vehicle identification lookup

The public VIN form on `/ai-search` uses the official NHTSA vPIC flat-format decoder. The former random vehicle generator has been removed. This integration does not use an AI model to infer vehicle facts and does not claim to verify replacement-part interchange.

## Provider contract

- Official API documentation: https://vpic.nhtsa.dot.gov/api/
- Dataset scope and source: https://vpic.nhtsa.dot.gov/
- Fixed request: `GET https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/{VIN}?format=json`

NHTSA documents flat-format decoding from manufacturer-submitted information, optional model year, partial decoding, and traffic controls. Its dataset primarily covers vehicles intended for the US market from model year 1981 onward. This form accepts a complete 17-character VIN; it does not guess an optional model year or substitute data when the provider reports an error.

The server maps `ModelYear`, `Make`, `Model`, `Trim`, `EngineModel`, `DisplacementL`, `EngineCylinders`, `EngineConfiguration`, `TransmissionStyle`, `BodyClass` and `DriveType`. The returned VIN must match the requested VIN. Provider error codes other than zero or missing year/make/model produce a 422 partial/unverified result, without a fabricated vehicle. Missing optional specifications stay null and are visibly labeled unknown.

## Bounds and behavior

`POST /api/vin-decode` requires same-origin JSON with only `{vin}`. VIN syntax excludes I, O and Q. The request body is limited to 1 KiB. There is one provider request, no redirect and no automatic retry; the server timeout is 8 seconds and the provider JSON body is limited to 64 KiB. Responses are private/no-store. Exceptions and raw provider errors are not logged or returned with VINs.

The shared origin check accounts for NextRequest normalizing loopback URLs to `localhost`: it recovers only a valid original loopback Host with the same scheme and port. The exact original Host takes precedence, so a request sent to `127.0.0.1` cannot pass by claiming an Origin of `localhost`. Public-domain matching is unchanged, and forwarded hosts/protocols are not trusted.

The browser identifies NHTSA as the recipient of the submitted VIN, clears stale results on input changes or a new lookup, and displays data provenance, lookup time and missing-field notices. Its catalog action says “Browse candidate parts”; the exact component code and configuration still require verification with a supplier or installer. No vehicle is silently saved.

The regression tests use mocked provider responses and exercise exact mapping, missing data, provider error codes, invalid VINs, fixed-host requests, timeout/cancellation, malformed and oversized responses, strict body validation and UI notices. No customer VIN or paid provider call is used for testing.
