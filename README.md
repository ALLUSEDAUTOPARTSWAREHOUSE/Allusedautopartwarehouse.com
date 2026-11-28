# AUAPW applications

## Build the Cloudflare operations portal

The AUAPW operations portal is a native Cloudflare Worker in
[`tools/auapw-operations-worker`](tools/auapw-operations-worker). It runs on the
existing `auapw-admin-preview` Worker and uses the existing staging sign-in,
source database, operations database, assistant service, and queue.

Use **Node 24 or later**. These commands run from the repository root and need no
dependency installation or Vercel account:

```sh
npm run build:cloudflare
npm run test:cloudflare
npm run check:cloudflare
npm run package:cloudflare
```

`package:cloudflare` rebuilds the Worker, checks JavaScript syntax, and verifies
the module inventory, source contents, deployment metadata, sizes, and SHA-256
hashes before writing `dist/cloudflare-upload.json` and its gzip copy inside the
Worker directory. The package contains the reviewed Cloudflare metadata and
twelve JavaScript modules; it contains no account token or runtime secrets.
Preparing a package does not publish it or change databases.

Deploy the verified modules to the existing Worker using Cloudflare's authorized
multipart Worker upload API, preserving the metadata's existing bindings. The
release receipt records the accepted Worker version and live verification.
See the [portal README](tools/auapw-operations-worker/README.md) for configuration,
permissions, provider setup, and recovery details.

## Build the separate Next.js application

The existing `npm run build` command builds the Eve runtime and Next.js
application for a compatible Node host. Its output is separate from the native
Cloudflare portal. The Cloudflare commands above do not deploy that application
or migrate its accounts and commerce data.

