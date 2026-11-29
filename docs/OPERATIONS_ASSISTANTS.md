# Department assistants for operational records

The existing embedded admin/staff assistant now includes read-only access to the native order operations service. No external supplier, payment, bank, refund, messaging or settlement provider is called by these tools. Selecting another supported AI model preserves the same server tools and authorization rules.

| Account | Operational AI scope |
| --- | --- |
| Administrator / explicit All access | Permitted full dashboard operational records and financial reports. |
| Limited Sales | Assigned source leads/orders and operational records allowed by the operations service. No company-wide customer or cost report. |
| Limited Support | Assigned source records, assigned chat and permitted operational cases. No company-wide cost report. |
| Limited Buying | Assigned operational orders, purchase orders, permitted supplier/case facts and purchase evidence. No global finance report. |
| Limited Finance | Assigned operational orders, cases, recorded costs/GP and scoped financial reports. |
| Limited Development | Development plans and permitted published knowledge/catalog only; no customer operational tools. |

Canonical roles are defined once in `lib/staff-access.ts`; the live staff session validates them. Role changes revoke sessions and unused invitations. New Buying/Finance accounts remain Limited unless All is separately confirmed. Their home is `/staff/operations`. Published knowledge requires the article's actual audience to include the account's department; adding departments does not broaden existing saved articles.

`createOperationsAssistantTools` exposes `listOperationsWork`, `readOrderOperations`, `readOperationsPurchaseOrder`, `readOperationalCase`, `getOrderCostProfit` and `getOperationsFinancialReport`. Every execution checks the captured live session and calls `getOrderOperationsIndex` or `getOrderOperationsDetail`, which applies current record permissions. The model cannot supply a staff actor or use an owner override. Financial tools additionally require Finance or All access, and still require the service's financial permission.

Responses retain exact decimal USD strings, recorded statuses, supplier restrictions, timestamps, internal source URLs and pagination/truncation metadata. Order source links preserve record identity; report links preserve month filters. The AI projects explicit business fields instead of passing complete records: customer contact information, addresses, private narrative notes, credential/payment secrets, arbitrary provider metadata and mutation actions are excluded. Product line facts, owner IDs, exact ledger references, reversals and case balances remain available when the service grants them.

Record lookup pages are bounded. Exact PO/case lookup uses the permitted bounded parent-order snapshot, so a missing entry with truncation is not represented as globally nonexistent. Order ledger evidence is capped at 80 entries; reported totals come from the service's full permitted aggregation, not that evidence sample. Missing financial evidence is unavailable or null, never a fabricated zero. Errors preserve authorization/unavailability semantics while suppressing raw storage error text.

Recorded GP and final GP are operational calculations. Missing required costs remain explicit; bank settlement, external refund execution, verified stock, delivery, tax, advertising costs and reconciled accounting profit are not established. Case expectations, posted settlements, write-offs and balances are distinct. A generated supplier request, customer response or reconciliation recommendation remains a draft. There is no write or money-execution tool in this integration.

Focused verification: `node --test scripts/operations-assistant-tools.test.cjs scripts/staff-assistant.test.cjs scripts/staff-auth-access.test.cjs scripts/knowledge.test.cjs scripts/assistant-models.test.cjs`. Tests use synthetic records and mocked service boundaries. Operations service transaction/scoping tests independently verify the underlying database permissions. No real customer data, invitations, provider requests or migrations are used by these tests.
