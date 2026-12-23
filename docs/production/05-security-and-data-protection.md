# 05 — Security, Data Protection & Draft DPIA

**Document ID:** DOC-05  
**Status:** Controlled Draft — Legal/Privacy & Independent Security Review Pending

## 1. Threat Model Summary (STRIDE)

| Threat | Example Attack | Mitigation Implemented / Required |
| --- | --- | --- |
| Spoofing | Forged bearer token or webhook callback | Server-verified JWT/OIDC signatures; provider callback token/signature verification; MFA (TOTP) |
| Tampering | Altered donation amount or posted ledger entry | Server-derived amounts; fixed-precision `NUMERIC(18,2)`; immutable posted journal triggers; append-only audit logs |
| Repudiation | Disputed financial approval or pastoral access | Structured `audit_logs` & `audit_log_events` recording actor, tenant, action, resource, timestamp, request ID |
| Information Disclosure | Cross-tenant IDOR or platform operator viewing pastoral notes | Application tenant guard + PostgreSQL `FORCE ROW LEVEL SECURITY` (`app_runtime` non-owner role); explicit ABAC flags for confidential domains |
| Denial of Service | Login brute-force, callback flood, large export | Request rate limiting, pagination caps, queue offloading via Valkey/BullMQ, bounded payload validation |
| Elevation of Privilege | Client submitting another `tenant_id` or escalating role | Active tenant derived strictly from verified `tenant_memberships`; explicit permission grants checked server-side on every route |

## 2. Confidential Access Boundaries

| Domain | Default Access | Explicit Permission Required |
| --- | --- | --- |
| Platform metadata & subscriptions | Platform operators | `platform:tenants:manage`, `platform:plans:manage` |
| Member directory & profiles | Authorized tenant staff | `members:read`, `members:write` |
| Individual giving & donor identity | Denied to general staff and senior pastor by default | `giving:individual:read` |
| Aggregated financial summaries | Authorized leadership/finance | `finance:summary:read` |
| Accounting ledger & expenses | Treasurer / finance officers | `accounting:journal:post`, `expenses:approve` |
| Pastoral care & counselling notes | Assigned pastor / explicitly authorized user | `pastoral:notes:read`, `pastoral:notes:write` |
| Welfare assessments & disbursements | Welfare committee / authorized pastor | `welfare:cases:manage` |
| Children's profiles & safeguarding | Dedicated safeguarding workers only | `children:safeguarding:read`, `children:checkin:manage` |

## 3. Cryptographic & Session Controls

- Passwords: `node:crypto` `scrypt` (RFC 7914) with 16-byte cryptographically random salt, high memory/cost parameters, and `timingSafeEqual` verification.
- Access tokens: Signed JWT (short-lived, default 15 min) paired with opaque rotated refresh sessions stored hashed (`SHA-256`) in `auth_sessions` enabling instant revocation.
- OIDC Mode: Verifiable JWKS integration with Keycloak for SSO and centralized MFA policy enforcement.
- MFA: RFC 6238 TOTP (6-digit, 30-second window, HMAC-SHA1) with secret encryption at rest.
- Sensitive field encryption: Pastoral case notes stored as encrypted ciphertext (`AES-256-GCM` envelope key from environment/KMS secret).
- Secrets handling: Zero credentials committed to source control; `.env.example` contains placeholders only; production secrets injected via secret manager.

## 4. Draft Data Protection Impact Assessment (DPIA) — Kenya

Under the Kenya Data Protection Act, 2019, processing religious affiliation, contact records, financial giving, children's records, and pastoral counselling constitutes high-sensitivity personal data requiring:

1. **Lawful Basis & Consent:** Explicit, granular, withdrawable consent (`member_consents`, `child_media_consents`) documented per purpose (communications, directory visibility, media consent).
2. **Data Minimization:** Mobile apps and public endpoints expose only minimum required fields.
3. **Data Subject Rights:** Documented workflows in `data_subject_requests` covering access, rectification, export, objection, and erasure/account deletion.
4. **Children's Data:** Guardian linkage and authorized pickup verification (`child_guardians`, `authorized_pickups`); stricter access domain separate from general ministry leadership.
5. **Controller / Processor Clarity:** Each tenant church acts as **Data Controller** for its congregation records; the platform operator acts as **Data Processor** under a written Data Processing Agreement (DPA).
6. **Breach Response:** Incident containment, log preservation, impact assessment, and statutory notification timelines documented in [08-operations-runbook.md](./08-operations-runbook.md).
7. **ODPC Registration:** Mandatory registration assessment tracked in [09-kenya-readiness-checklist.md](./09-kenya-readiness-checklist.md).

> This DPIA is a technical draft and must be reviewed and signed off by qualified legal/privacy counsel and church governance before real personal data is loaded.
