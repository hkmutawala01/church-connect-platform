# 04 — UI/UX Design System & Application Blueprint

**Document ID:** DOC-04

## 1. Visual Direction & Tenant Theming

CHURCH CONNECT establishes an understated, authoritative visual language:

| Token | Default Value | CSS Custom Property | Purpose |
| --- | --- | --- | --- |
| Primary Navy | `#0B1F3A` | `--cc-primary` | Brand anchor, navigation rail, primary actions |
| Primary Deep | `#071529` | `--cc-primary-dark` | Hover states, dark surfaces |
| Accent Gold | `#C69C4A` | `--cc-accent` | Highlights, active markers, key callouts |
| Surface | `#FFFFFF` | `--cc-surface` | Cards, panels, forms |
| Canvas | `#F4F6F9` | `--cc-canvas` | Application background |
| Border | `#DDE3EC` | `--cc-border` | Hairline dividers |
| Text Primary | `#102033` | `--cc-text` | Primary copy (WCAG AAA on white) |
| Text Muted | `#52637A` | `--cc-text-muted` | Supporting labels (WCAG AA on white) |
| Success | `#1A7A54` | `--cc-success` | Verified, balanced, present |
| Warning | `#B47412` | `--cc-warning` | Pending follow-up, draft |
| Danger | `#B42318` | `--cc-danger` | Errors, safeguarding alerts, reversals |

Every tenant overrides `--cc-primary`, `--cc-accent`, logo, favicon, and display typography through `tenant_branding` configuration loaded dynamically at runtime.

## 2. Role-Specific Application Experience

### Public Website (`apps/web`)
Home, About, Vision & Mission, Branches, Ministries, Service Times, Sermons, Events, Online Giving info, Visitor Registration form, Prayer Request form, Contact, Privacy Notice & Account Deletion Request (`/account-deletion`).

### Church Administration Portal (`apps/admin`)
Dense operational workspace: Overview KPIs (clickable, permission-filtered), People & Families, Visitors & Follow-ups, Attendance Sessions & Check-in, Ministries, Small Groups, Events & Registrations, Volunteers, Worship, Giving & Double-Entry Finance, Pastoral & Prayer (permission-gated), Children's Safeguarding (permission-gated), Sermons & Discipleship, Communications, Reports, and Settings (Branding, Roles, Integrations).

### Pastor & Leadership Portal (`apps/pastor`)
Streamlined leadership view avoiding administrative clutter: Leadership Overview, Congregation Summary, Branch Selector, Visitor Follow-ups, Assigned Prayers, Attendance Trends, Ministry & Group Engagement, Authorized Giving Summary (aggregated unless explicit donor permission granted), Leadership Tasks.

### Platform Owner Console (`apps/platform-console`)
Commercial operator workspace strictly isolated from confidential church records: Platform Overview, Tenants Directory, Tenant Onboarding Wizard, Subscription Plans & Feature Entitlements, Integration & System Health, Platform Audit Log Metadata, Suspension/Reactivation & Offboarding Export Requests.

### Member Mobile App (`apps/mobile`)
Native 5-tab architecture optimized for Android devices and intermittent connectivity:
1. **Home** — Tenant-branded greeting, service times, quick actions, announcements
2. **Word** — Bible, daily devotionals, reading plans, sermons
3. **Connect** — Events, calendar, ministries, small groups, prayer
4. **Give** — Giving categories, payment initiation (pending Daraja config), receipts
5. **More** — Profile, family, directory, discipleship, volunteers, documents, privacy, account deletion

Additional pre-auth screens: Splash, Welcome, Login, Register, Church Selection / Invite Code.
