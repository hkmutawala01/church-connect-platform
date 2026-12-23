# 09 — Kenya Production Readiness Checklist

**Document ID:** DOC-09  
**Rule:** Real congregation records and live donations must not be processed until every applicable gate below is signed off.

| Category | Gate Item | Owner | Status |
| --- | --- | --- | --- |
| Data Protection | Privacy notice published covering member, visitor, child, and donor data | Governance / Legal | Pending |
| Data Protection | Granular consent templates configured (`member_consents`, `child_media_consents`) | Church Admin | Pending |
| Data Protection | Retention and deletion schedule approved | Governance / Legal | Pending |
| Data Protection | Written Data Processing Agreement (DPA) executed between platform operator and HKM | Legal | Pending |
| Data Protection | Draft DPIA ([05-security-and-data-protection.md](./05-security-and-data-protection.md)) reviewed and approved | Privacy Counsel | Pending |
| ODPC Registration | Confirm mandatory Data Controller / Data Processor registration status with ODPC | Legal / Governance | Pending |
| ODPC Registration | Complete registration via ODPC portal prior to live data onboarding | Church Leadership | Pending |
| Payments (Daraja) | Safaricom Daraja sandbox app credentials configured and STK Push / C2B tested | Finance & Tech | Pending credentials |
| Payments (Daraja) | Production Daraja paybill/till credentials, callback verification, and reconciliation approved | Treasurer & Tech | Pending |
| Financial Controls | Approved Chart of Accounts, fund restrictions, and dual-approval expense policy | Treasurer & Elders | Pending |
| Mobile Stores | Google Play account deletion flow verified (in-app screen + external web `/account-deletion`) | Mobile & Legal | Web route implemented; store test pending |
| Mobile Stores | Apple App Store privacy nutrition labels & account deletion verified | Mobile & Legal | Pending |
| Security | Independent penetration test & remediation sign-off | Security Specialist | Pending |
| Operations | Encrypted backup & full restoration test evidence recorded | SRE / Ops | Local drill passed (PostgreSQL 18 `pg_dump`/`pg_restore`); production off-site drill pending |
| Governance | Role assignment approvals for Senior Pastor, Treasurer, Safeguarding Lead, Admin | HKM Leadership | Pending |
| Commercial Proof | Second independent church onboarded via console with zero code changes | Platform Engineering | Pending pilot |
