# Prior operations Worker bundle

`2026-11-28-before-unification.tar.gz` preserves the six exact module bytes from the prior local deployed-build directory and its original build manifest. The original build identifier is `2026.11.28-operations.1`. Each module matched the original manifest before archiving, and every archive member was read back and hashed after creation.

This is a source/bundle recovery artifact. It contains no environment files, database exports, runtime logs, or knowledge uploads. A targeted credential-literal scan found no private-key blocks, known credential token patterns, JWT literals, or long literal credential assignments in the seven included files. Runtime credentials remain outside this archive.

## Archive verification

- Archive: `2026-11-28-before-unification.tar.gz`
- Bytes: 58,346
- SHA-256: `fd55ebd302e20fe7ca2f4ac4f9d09c12cb01c77a8298b6a9619a3888ca619c35`
- Machine-readable checks: `manifest.json`

| Archive member | Bytes | SHA-256 |
| --- | ---: | --- |
| `worker.js` | 22,022 | `4b72d39c88b6b283bb662f1bf2cbb46c931ea23048c63a2d7a63ae0fdfa14fcd` |
| `ui.js` | 107,471 | `d78b47739d04b73ba79fafb7ef2f0160145816b3f5b83c6cc927bbf4b92c533e` |
| `data.js` | 16,167 | `dc14dbdbc5767167c01fbb31e1b2a6b550af81efc0577f292b08c64cdd1a39d1` |
| `schema.js` | 34,747 | `3b61c8c122b5bc50b3eb81de2843e99784c976c39634b17016c77147201a41af` |
| `staging-auth.js` | 7,847 | `639ecf9911b65b8c1409d48bbfc0892e420795a98822bd9d74316c8d3b09a656` |
| `ai.js` | 27,370 | `0430db8474a6a187cf90380f70f08ddb5abf2d0c3dc47773c9ce4878233db26b` |
| `manifest.json` | 923 | `4733c85d9cde8c46e03966874a4696787e916b061f885a21470ef9f893a669bb` |

## Recovery use

Extract into a separate review directory and verify the hashes before packaging any rollback. The archive has only the original six JavaScript modules and original manifest; use the existing Worker identity and its reviewed bindings when preparing a rollback. Restoring these module bytes does not restore or alter either database. Keep the additive operations knowledge tables so a later corrected release can read their saved records. Any actual rollback is a separate deployment action requiring the deployment owner's verification.
