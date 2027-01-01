# VeriFund
# Smart Event Financial Management and Budget Intelligence

## Comprehensive Technical Report

**Document type:** Publication-quality technical report  
**Source:** Project README and documented VeriFund implementation  
**Application:** VeriFund  
**Technology baseline:** Next.js 15.5, TypeScript 5.9, PostgreSQL 16, and Prisma 6.19  
**Report date:** 23 December 2026

---

## Document Purpose

This report presents VeriFund as a complete reference for understanding the platform's purpose, capabilities, architecture, data model, operational workflows, security controls, deployment modes, testing approach, and known constraints. It is intended for academic reviewers, technical assessors, administrators, organizers, developers, and stakeholders who require an end-to-end view of the system.

The report follows the complete source document and expands each major subject with explanatory context. Statements marked as implementation characteristics are derived directly from the documented project. Where the source does not provide a fact, the report does not invent one.

---

# Table of Contents

1. Executive Summary
2. Introduction and Background
3. Problem Context and Product Objectives
4. Functional Scope
5. User Roles and Visibility
6. Application Architecture
7. Technical Stack
8. Data Model and Domain Relationships
9. Money Handling and Financial Integrity
10. Event and Budget Management
11. Contributions and Income
12. Expense Lifecycle
13. Expense Integrity Engine
14. Duplicate Receipt Detection
15. Receipt Authenticity Gate
16. Receipt Storage and OCR
17. Append-Only Ledger and Corrections
18. Settlement Workflow
19. Predictive Budget Intelligence
20. Reporting and CSV Exports
21. Administration, Users, and Audit
22. Authentication, Sessions, and Authorization
23. Operational Workflows
24. Testing Strategy
25. Installation and Local Operation
26. Deployment Architecture
27. Production Operations and Smoke Testing
28. Security Controls
29. Known Limitations
30. Findings and Observations
31. Conclusion
32. References and Source Documentation

---

# 1. Executive Summary

VeriFund is a smart event financial management and budget intelligence platform designed for student clubs and event teams. It replaces the risks associated with financial records distributed across spreadsheets, chat applications, and folders of receipts by providing a controlled environment for planning budgets, recording contributions, submitting expenditures, authenticating receipt documents, reviewing expenses, approving reimbursements, forecasting spending, and reporting to stakeholders.

The platform is organized around event-level financial control. Each event has a lifecycle, an overall budget, category allocations, income contributions, expense claims, a transaction ledger, settlements, audit information, and optional saved forecasts. All principal records remain connected to an event, allowing the interface and backend to enforce event-scoped access and produce a coherent financial position.

VeriFund combines deterministic rules and human review rather than presenting automated integrity checks as conclusive fraud decisions. Its expense integrity engine evaluates claims using ten configurable rules and produces an explainable risk score. A claim can pass the integrity check but still requires a reviewer, while warning or flagged scores indicate additional scrutiny. This separation is important: the system helps reviewers identify risk patterns but does not replace professional judgment.

The receipt pipeline includes several independent safeguards. A file is checked for size and signature, hashed for duplicate detection, processed through optional OCR, and passed through a receipt authenticity gate before storage. Clear non-receipts may be rejected and are not stored. Inconclusive documents may be accepted with an explicit unverified status. OCR output is treated as a suggestion, not a final transcription, and must be confirmed manually.

Financial accuracy is supported through integer paise storage and calculation. Rupee values are parsed into paise and are never represented or calculated through floating-point arithmetic. Display and CSV export convert amounts into rupee values at the boundary. The ledger is append-only and protected by PostgreSQL triggers as well as an application layer that exposes no update or delete API.

For forecasting, VeriFund deliberately favors transparency over opaque prediction. It calculates a spending window, expected claim values, approved spending, baseline commitments, run-rate projections, and historical category behavior. These components are blended and presented in the interface together with progress, confidence, weights, category forecasts, and overrun warnings. The forecast is explicitly a projection rather than a guarantee.

The application supports administrators, organizers, and viewers with different capabilities and information visibility. Server-side authorization protects every domain action, and database-backed sessions allow account and session changes to take effect immediately. The architecture includes audit records for significant activities, including login, uploads, changes, reviews, settlements, exports, and configuration updates.

The documented deployment path supports local PostgreSQL and local receipt storage, as well as hosted PostgreSQL and Cloudinary for serverless environments such as Vercel. The platform includes a local OCR fallback, optional vision providers for receipt authenticity, and an offline receipt heuristic mode. The source also clearly identifies limitations: OCR can misread values, PDFs are not OCR-processed, the integrity engine is rule-based, and local storage is not suitable for ephemeral serverless filesystems.

---

# 2. Introduction and Background

Event finance requires several operations to remain connected:

1. a budget must be planned;
2. funds must be recorded as they arrive;
3. purchases must be claimed and supported;
4. claims must be reviewed;
5. approved expenditure must update the financial position;
6. reimbursements must be approved and paid;
7. stakeholders must receive accurate reports.

When these operations are handled through unrelated spreadsheets and messages, the same evidence may be copied repeatedly, and discrepancies are difficult to detect. Missing bills, duplicate claims, repeated invoice numbers, category overruns, future-dated transactions, unusual amounts, and unclear reimbursement states can remain hidden until late in the event.

VeriFund is designed to establish one controlled record of the event's finances. It combines event budgeting, contributions, expenses, verification, receipt documents, approvals, settlements, reporting, and forecasts in an integrated application. It also creates an audit trail and append-only financial history so that changes and approvals can be explained rather than inferred.

The platform does not assume that every claim is trustworthy or that every integrity alert proves fraud. Instead, it provides a structured review queue, evidence, rule explanations, and role-based controls. Final approval remains with a human reviewer.

---

# 3. Problem Context and Product Objectives

## 3.1 Fragmented Event Finance

The source identifies three common sources of fragmented event finance:

- spreadsheets;
- chat messages; and
- folders of receipts.

This fragmentation creates operational and accounting risks. A contributor may not know whether a contribution is already recorded. An organizer may submit an expense with a receipt that was already used. A reviewer may not be able to tell whether a category has enough remaining allocation. A stakeholder may see a budget total but not the approved, pending, planned, or settled positions.

VeriFund addresses this fragmentation by assigning financial activity to event records and, wherever applicable, categories, users, expenses, ledger entries, and settlements.

## 3.2 Core Objectives

The platform has four principal objectives.

### Objective 1: Make Every Rupee Traceable

VeriFund associates financial records with events and uses reference numbers, relations, ledger entries, and audit records to establish traceability. Contributions, approved expenses, corrections, settlements, and adjustments are represented in the ledger.

### Objective 2: Detect Risk Before Approval

The integrity engine applies configurable checks to submitted claims. It does not operate as an automated fraud verdict: a score indicates whether additional review is appropriate.

### Objective 3: Explain Financial Decisions

The system shows triggered verification rules, suggested next actions, forecast inputs, component weights, and settlement stages. The UI is designed to expose the basis for a decision rather than hiding results behind a single opaque value.

### Objective 4: Support Role-Sensitive Financial Reporting

Administrators, organizers, and viewers receive role-appropriate access. For example, a viewer may see verified claims and aggregate settlement information but cannot view pending or flagged claims or settlement details intended for the responsible organizer or administrator.

---

# 4. Functional Scope

## 4.1 Budgeting and Income

VeriFund supports:

- event lifecycle states of `DRAFT`, `ACTIVE`, `COMPLETED`, and `ARCHIVED`;
- category allocations with allocated and planned amounts;
- reallocation requests requiring admin approval;
- contributions from institutions, sponsors, organizers, donations, and other sources; and
- event-level financial dashboards.

The event dashboard presents budget, approved spend, pending commitments, remaining balance, and utilization.

## 4.2 Expense Management

An expense submission includes:

- vendor;
- category;
- description;
- amount;
- tax;
- transaction date;
- invoice number; and
- up to five receipt files.

The submission process stores rupee amounts as paise. Receipt files may be uploaded, validated, OCR-processed, classified, and attached to the claim.

The review queue exposes a risk score, triggered rules, and suggested actions. An expense can be approved, rejected, or sent back for correction. Approval posts the expense to the ledger and creates a settlement. Corrections create a new expense record linked to the original, rather than modifying the original record.

## 4.3 Forecasting

Predictive budget intelligence uses a transparent blend of:

- approved spending;
- expected values of pending claims;
- planned category spend;
- elapsed event-window progress;
- run-rate; and
- historical category behavior.

The UI presents the method, confidence, progress, component weights, category predictions, and overrun warnings. Saved forecasts can be used in reports.

## 4.4 Ledger and Settlements

Contributions and approved expenses create ledger entries. Corrections append delta entries that reference the original. Settlement payments append informational entries because the underlying expense is already recognized. Ledger updates and deletes are prohibited by database triggers.

The settlement lifecycle is `PENDING → APPROVED → PAID`, with `REJECTED` available as an alternative outcome. Approval and payment are separate, audited actions.

## 4.5 Reporting and Administration

Reporting features include:

- a dashboard;
- an event report;
- CSV exports;
- admin user management;
- role changes;
- account deactivation;
- audit viewing;
- password change;
- session revocation; and
- verification-rule configuration.

---

# 5. User Roles and Visibility

## 5.1 Role Model

VeriFund defines three primary application roles:

| Role | Primary responsibility |
|---|---|
| Administrator | Manage events, budgets, reviews, settlements, users, rules, audit records, and overall reporting |
| Organizer | Submit expenses and receipts, record allowed financial activity, request reallocations, and manage own reimbursement information |
| Viewer | Review verified financial activity and aggregate reporting without access to pending or flagged claim details |

Event membership additionally distinguishes assigned organizers and viewers from users who are not members of a particular event.

## 5.2 Capability Matrix

| Capability | Admin | Organizer | Viewer |
|---|:---:|:---:|:---:|
| Access all events | Yes | No | No |
| Access assigned events | Yes | Yes | Yes |
| Create/edit events and budgets | Yes | No | No |
| Request reallocation | Yes | Yes | No |
| Record contributions | Yes | Yes | No |
| Submit expenses and receipts | Yes | Yes | No |
| See pending and flagged claims | Yes | Yes | No |
| Run integrity checks | Yes | Own submissions | No |
| Approve/reject claims | Yes | No | No |
| Approve/pay settlements | Yes | No | No |
| View settlement records | All | Own only | Aggregate only |
| View forecast page | Yes | Yes | No |
| Manage users, rules, and audit | Yes | No | No |
| Export expenses | All | All event claims | Verified only |
| Export settlements | All | Own only | No |

## 5.3 Visibility Interpretation

The role matrix should be interpreted together with event membership. An organizer or viewer may receive access only to assigned events; an administrator can access all events. The server enforces these restrictions independently of the navigation interface.

---

# 6. Application Architecture

## 6.1 High-Level Structure

VeriFund uses a Next.js 15 App Router architecture with React 19 and TypeScript. The application separates presentation components, server actions, route handlers, domain services, pure financial calculations, integrity logic, forecasting logic, receipt handling, database access, authentication, and audit support.

```text
Browser / React UI
        |
        | Server actions or HTTP route requests
        v
Authorization and validation
        |
        | requireAdmin / requireEventAccess
        | assertEventWrite / assertEventReview
        v
Domain services or pure engines
        |
        | Prisma
        v
PostgreSQL database
        |
        +--> Audit records
        +--> Ledger entries
        +--> Settlement records
        +--> Verification results
        +--> Saved forecasts
```

## 6.2 Source Structure

The source layout is logically divided as follows.

### Application Routes

- `(auth)`: login and registration.
- `(app)`: authenticated application shell.
- Dashboard: overall financial overview.
- Events: list, create, overview, budget, contributions, expenses, team, and edit.
- Expenses: list, submit, detail, and edit.
- Review: administrator integrity queue.
- Intelligence: budget forecast.
- Ledger: append-only financial records.
- Settlements: reimbursement lifecycle.
- Reports: event-level reporting.
- Users: administrator account management.
- Audit: activity trail.
- Settings: profile, security, and verification rules.

### API Route Handlers

The application documents three principal route groups:

- `/api/receipts/upload`;
- `/api/receipts/[id]`; and
- `/api/export/[type]`.

These endpoints handle receipt upload and secure delivery and provide role-scoped CSV exports.

### Components

The component layer includes:

- authenticated application layout;
- chart islands;
- expense forms and review actions;
- event and team editors;
- settlement controls;
- shared filters and print controls;
- shadcn-style UI primitives; and
- badges, dialogs, tables, alerts, progress indicators, and cards.

### Library Modules

The library layer includes:

- server actions;
- authentication and access control;
- financial calculations and snapshots;
- the integrity engine;
- forecasting and historical comparisons;
- receipt storage and OCR;
- database-backed domain services;
- audit support;
- constants;
- database configuration;
- money utilities; and
- Zod validation.

## 6.3 Request Flow

The documented request flow is:

1. a server component or server action receives the request;
2. the appropriate authorization check is performed;
3. event access or write/review authority is validated;
4. a service or pure engine performs domain logic;
5. Prisma executes a database transaction;
6. audit and ledger changes are appended where applicable; and
7. the UI is revalidated.

Middleware performs session-cookie redirection, but it is not the authorization boundary. Actual server actions and route handlers recheck identity, role, and event membership.

## 6.4 Architectural Diagram

```text
                           +----------------------+
                           | Administrator        |
                           | Organizer            |
                           | Viewer               |
                           +----------+-----------+
                                      |
                                      v
                           +----------------------+
                           | Next.js App Router   |
                           | React / TypeScript   |
                           +----------+-----------+
                                      |
              +-----------------------+-----------------------+
              |                                               |
              v                                               v
     +------------------+                         +----------------------+
     | Server Actions   |                         | API Route Handlers   |
     | - events         |                         | - receipt upload     |
     | - expenses       |                         | - receipt download   |
     | - contributions  |                         | - CSV exports        |
     | - settlements    |                         +----------+-----------+
     | - users / rules  |
     +--------+---------+
              |
              v
     +-----------------------------+
     | Authorization / Validation  |
     | - session                   |
     | - role                      |
     | - event membership          |
     | - Zod schemas               |
     +--------------+--------------+
                    |
                    v
     +-----------------------------+
     | Services and Pure Engines   |
     | - finance                   |
     | - integrity                 |
     | - forecasting               |
     | - receipt/OCR/storage       |
     +--------------+--------------+
                    |
                    v
     +-----------------------------+
     | Prisma ORM                  |
     +--------------+--------------+
                    |
                    v
     +-----------------------------+
     | PostgreSQL                  |
     | - domain tables             |
     | - append-only triggers      |
     +-----------------------------+
```

---

# 7. Technical Stack

| Area | Choice | Role |
|---|---|---|
| Framework | Next.js 15.5 App Router | Routing, server rendering, server actions, API routes |
| UI library | React 19 | Interactive components and pages |
| Language | TypeScript 5.9 | Type-safe application code |
| Styling | Tailwind CSS 3.4 | Utility-based styling |
| UI primitives | shadcn-style components | Buttons, dialogs, cards, tables, badges, and forms |
| Icons | Lucide | Interface iconography |
| Charts | Recharts 2.15 | Budget and cashflow visualizations |
| Database | PostgreSQL 16 | Persistent financial and audit records |
| ORM | Prisma 6.19 | Schema, migrations, and database access |
| Authentication | Database-backed sessions | Server-side sessions independent of a signing secret |
| Password security | bcryptjs | Password hashing |
| Validation | Zod 3.25 | Schema validation of inputs |
| OCR | Tesseract.js 5 | Image text extraction |
| Document check | Gemini 2.5 Flash by default, OpenAI or OpenRouter optionally | Vision-based document classification |
| Image processing | Sharp 0.35 | Image operations and perceptual processing support |
| Tests | Vitest 3.2 | Pure business logic testing |

## 7.1 Framework and Runtime

Next.js serves both application pages and server endpoints. Server actions encapsulate domain mutations, while route handlers serve receipt and export operations. React components render the interface. Because the application is built with a Node.js runtime, it can run Tesseract.js and route receipt processing through server-side code.

## 7.2 Database and ORM

PostgreSQL stores all event, user, session, finance, receipt, verification, ledger, settlement, audit, and forecast records. Prisma provides the typed data access layer and migration mechanism.

The schema uses a separate direct URL for migrations and introspection. A local deployment may use the same database URL for both runtime and migrations, while a hosted deployment should distinguish the pooled runtime connection from the direct migration connection.

## 7.3 Document and Vision Dependencies

Receipt processing depends on Tesseract.js for OCR and an optional vision provider for authenticity classification. The provider can be Gemini, OpenAI, or OpenRouter. If no provider is configured or available, the system can use a local heuristic or intentionally disable the gate.

---

# 8. Data Model and Domain Relationships

## 8.1 Core Models

The Prisma data model contains the following principal entities:

| Model | Domain purpose |
|---|---|
| `User` | Identity, role, account state, and user relations |
| `Session` | Database-backed session records |
| `Event` | Event details, lifecycle, budget, and domain collections |
| `EventMember` | Event-specific membership and organizer/viewer role |
| `BudgetAllocation` | Category allocation and planned spending |
| `ReallocationRequest` | Proposed movement of funds between categories |
| `Contribution` | Income and funding records |
| `Expense` | Submitted expenditure claims |
| `Receipt` | Uploaded evidence and OCR/document-check metadata |
| `VerificationRule` | Configurable integrity rule settings |
| `VerificationResult` | Risk outcome of an integrity evaluation |
| `DuplicateMatch` | Evidence of a duplicate claim |
| `LedgerEntry` | Append-only financial transaction |
| `Settlement` | Reimbursement approval and payment |
| `AuditLog` | Auditable administrative and financial activity |
| `BudgetForecast` | Saved explainable forecast |

## 8.2 Identity and Sessions

`User` stores a name, unique email, password hash, role, active state, and timestamps. A user can own several sessions and participate in events through `EventMember`.

`Session` stores a token hash, user relation, expiration, and creation time. The token itself is not stored. Sessions are indexed by user and expiration.

## 8.3 Events and Budgets

`Event` stores its name, description, location, start/end dates, total budget in paise, status, creator, and timestamps. It connects to members, budget allocations, contributions, expenses, ledger entries, settlements, audit records, forecasts, and reallocation requests.

`BudgetAllocation` belongs to an event and has a unique name within that event. It stores both allocated and planned paise. It is also linked to expenses and reallocation requests.

`ReallocationRequest` records transfer of an amount from one category to another. It includes the requesting user, optional deciding user, status, decision time, reason, and decision note.

## 8.4 Contributions

`Contribution` identifies a funding source and stores:

- unique reference;
- event;
- contributor name and optional contact details;
- amount;
- contribution type;
- optional description;
- contribution date; and
- recording user.

## 8.5 Expenses and Receipts

`Expense` stores a unique reference, event, category, vendor, description, amount, tax, transaction date, invoice number, status, submitter, reviewer, review notes, and correction linkage.

An expense may have receipts, verification results, duplicate matches, and a single settlement. Corrections point back to an original expense.

`Receipt` stores the expense relation, storage provider/key, filename, MIME type, size, SHA-256 hash, perceptual hash, OCR text and fields, OCR status/error, document verdict, provider-specific document metadata, uploader, and creation time.

## 8.6 Integrity Entities

`VerificationRule` stores the rule key, label, description, enabled state, weight, and JSON parameters.

`VerificationResult` stores the expense, status, risk score, triggered rules, human-readable explanation, engine version, and evaluation time.

`DuplicateMatch` connects a source expense to a matched expense and identifies the matching level: exact file, invoice, or perceptual.

## 8.7 Ledger and Settlement

`LedgerEntry` stores the event, transaction type, reference, signed monetary amount, description, creator, correction relation, metadata, and creation time.

`Settlement` stores the unique reference, event, organizer, expense, approved amount, status, approval and payment users/dates, notes, and timestamps.

## 8.8 Audit and Forecasts

`AuditLog` stores actor, event, action, entity type and ID, description, metadata, and creation time.

`BudgetForecast` stores event, method, predicted final amount, predicted overrun, confidence, input JSON, category forecast JSON, creator, and creation time.

## 8.9 Key Constraints

The schema enforces several important constraints:

- event membership is unique by event and user;
- event, contribution, expense, and settlement references are unique;
- an expense has at most one settlement;
- foreign-key indexes support event-scoped queries;
- check constraints reject positive-amount and date-range violations;
- the ledger is append-only through PostgreSQL triggers;
- invoice numbers are indexed for duplicate checks;
- relationships support cascade behavior where appropriate.

The source names the ledger triggers `ledger_entry_no_update` and `ledger_entry_no_delete`.

---

# 9. Money Handling and Financial Integrity

## 9.1 Integer Paise Model

VeriFund does not use floating-point values for stored or calculated rupee amounts. User input is parsed into integer paise through `src/lib/money.ts`, and database columns use `Int`.

This design is important because decimal arithmetic in binary floating-point can create rounding issues. Converting immediately to an integer unit makes allocation checks, totals, forecasts, settlement amounts, exports, and ledger calculations consistent.

For example, ₹100.50 is represented as 10,050 paise. The system applies arithmetic to 10,050 rather than to a binary floating-point approximation of 100.50.

## 9.2 Formatting Boundary

Formatting to INR occurs only when data is displayed or exported to CSV. Internal data remains in integer paise until that boundary.

The system validates invalid, negative, over-precise, and oversized monetary amounts. This prevents unsupported values from entering financial calculations and reduces the chance of silent rounding or overflow.

## 9.3 Integrity Benefits

Integer paise storage supports:

- exact totals;
- exact correction deltas;
- consistent category spending;
- utilization calculations;
- expected pending values;
- settlement totals;
- exact ledger comparisons;
- plain decimal CSV output.

## 9.4 Example

If a category has an allocation of ₹50,000 and an approved expense of ₹12,345.50, the records are 5,000,000 paise and 1,234,550 paise respectively. Their subtraction is exact:

```text
5,000,000 - 1,234,550 = 3,765,450 paise
```

The UI then converts 3,765,450 paise into ₹37,654.50.

---

# 10. Event and Budget Management

## 10.1 Event Lifecycle

The event lifecycle has four states:

| State | Meaning |
|---|---|
| `DRAFT` | Event is being prepared |
| `ACTIVE` | Event is currently managed for finance |
| `COMPLETED` | Event has ended and may contribute to historical forecasts |
| `ARCHIVED` | Event is retained for reference without active management |

The source does not specify transition rules beyond these states. Therefore, their exact workflow must be implemented in the application code or are not described in the source document.

## 10.2 Event Details

An event contains:

- name;
- description;
- location;
- start date;
- end date;
- total budget;
- status;
- creator; and
- timestamps.

## 10.3 Category Allocations

Each category budget contains:

- category name;
- allocated paise;
- planned paise;
- optional notes; and
- event relation.

The distinction between allocated and planned amounts supports a difference between the budget assigned to a category and the amount expected to be spent in that category.

## 10.4 Reallocation Requests

An event team can request that funds move from one category to another. A reallocation record captures:

- source category;
- destination category;
- amount;
- reason;
- requestor;
- status;
- decision user;
- decision time; and
- decision note.

Admins approve or reject reallocations. Organizers may request reallocations, while viewers cannot.

## 10.5 Event Dashboard

The event dashboard combines budget and activity into a single view:

- total budget;
- approved spend;
- pending commitments;
- remaining balance; and
- utilization.

This helps stakeholders distinguish between money actually approved and money that is merely pending or planned.

---

# 11. Contributions and Income

## 11.1 Contribution Types

The data model supports the following contribution types:

- `ORGANIZER`;
- `SPONSORSHIP`;
- `INSTITUTIONAL`;
- `DONATION`; and
- `OTHER`.

## 11.2 Contribution Fields

A contribution record includes:

- contributor name;
- optional email;
- optional phone;
- amount;
- type;
- optional description;
- contribution date;
- recording user; and
- event.

## 11.3 Accounting Position

Contributions post signed ledger entries. As a result, contributions affect the ledger and income position for the event. The source describes approved expenses as further ledger entries, but it does not provide a separate net-income formula. The finance calculations are therefore understood through the ledger and dashboard snapshots defined in the implementation.

## 11.4 Recording and Visibility

Administrators and organizers can record contributions. The source does not grant this capability to viewers. Because the records are event-scoped, event access checks determine whether a logged-in user may create or view contributions.

---

# 12. Expense Lifecycle

## 12.1 Submission

The expense submission process begins with an expense form. The submitter provides the vendor, category, description, amount, tax, transaction date, invoice number, and receipt files.

The system supports up to five receipt files. The upload route verifies:

- session;
- event write permission;
- file size;
- accepted file signatures; and
- authenticity.

The first upload-level limit is 4 MB.

## 12.2 Expense Status

An expense may have one of five status values:

| Status | Meaning |
|---|---|
| `PENDING` | Submitted, but waiting for review or no significant integrity alert |
| `UNDER_REVIEW` | Warning score or other review context |
| `VERIFIED` | Expense was approved by a reviewer |
| `FLAGGED` | Integrity score reaches the flagged threshold |
| `REJECTED` | Reviewer rejected the claim |

## 12.3 Verification Status

The integrity engine produces a separate verification status:

| Verification status | Risk score |
|---|---:|
| `PASSED` | 0–24 |
| `WARNING` | 25–59 |
| `FLAGGED` | 60–100 |

The risk threshold normally changes the claim status to `PENDING`, `UNDER_REVIEW`, or `FLAGGED`, respectively.

## 12.4 Review Queue

The review page presents risk score, triggered rules, and suggested next actions. Reviewers can approve, reject, or request correction.

Approval:

- verifies the expense;
- posts the claim to the ledger;
- creates a settlement.

Rejection prevents the claim from being treated as verified expense. The source does not define whether rejection may include partial settlement in every scenario, but the settlement workflow uses an approved amount after approval.

## 12.5 Correction Workflow

A correction is not an edit to the original expense. Instead, the system creates a new expense record linked through `correctionOfId` and marks `isCorrection`.

The original remains immutable. The correction creates a separate expense and an appended ledger correction delta where applicable. This permits the current corrected state and its historical origin to coexist.

## 12.6 End-to-End Expense Flow

```text
Create expense
      |
      v
Upload receipts
      |
      +--> signature / size validation
      +--> SHA-256 and perceptual hash
      +--> optional OCR
      +--> authenticity gate
      +--> storage and Receipt record
      |
      v
Submit expense
      |
      v
Run integrity engine
      |
      +--> triggered rules
      +--> explanation
      +--> risk score
      +--> status
      |
      v
Human review
      |
      +--> reject
      +--> request correction
      +--> approve
              |
              v
       Ledger expense entry
       Settlement record
```

---

# 13. Expense Integrity Engine

## 13.1 Purpose and Method

The expense integrity engine is a deterministic, configurable set of checks that runs when a claim is submitted and can be rerun by a reviewer. It does not use machine learning. Each rule has a default weight, enabled state, and JSON parameters.

The engine calculates a risk score. The source classifies the score into passed, warning, and flagged ranges, but emphasizes that it is an indicator for human review rather than an automated fraud verdict.

## 13.2 Rule Catalog

| Rule | Default weight | Detection purpose |
|---|---:|---|
| `DUPLICATE_RECEIPT` | 50 | Same SHA-256 file, matching invoice/vendor/amount/date, or perceptual duplicate under guardrails |
| `REPEATED_INVOICE` | 35 | Invoice number already used on another claim |
| `CATEGORY_BUDGET_EXCEEDED` | 30 | Claim pushes a category over allocation |
| `MISSING_RECEIPT` | 25 | No supporting file attached |
| `TRANSACTION_LIMIT` | 20 | Single claim above ₹25,000 |
| `MULTIPLE_SIMILAR_SUBMISSIONS` | 20 | Same vendor and amount submitted within seven days |
| `TAX_EXCEEDS_AMOUNT` | 20 | Tax is greater than total |
| `OUTSIDE_EVENT_PERIOD` | 15 | Transaction outside preparation/event window |
| `UNUSUAL_AMOUNT` | 15 | Statistical outlier compared with other claims |
| `FUTURE_DATED` | 10 | Transaction date is in the future |

## 13.3 Rule Configuration

Administrators can edit enabled states, weights, and parameters under **Settings → Verification**. This makes the engine adaptable to an institution's policy while preserving the need for a human decision.

## 13.4 Interpretation of Scores

### 0–24: PASSED

The system maps this range to `PASSED` and generally leaves the claim status as `PENDING`. `PENDING` still requires human approval. Passing integrity checks does not mean the expense is automatically approved.

### 25–59: WARNING

The engine marks the claim with `WARNING` and usually sets `UNDER_REVIEW`. The claim has one or more notable patterns that merit human attention.

### 60–100: FLAGGED

The engine marks the claim `FLAGGED`. This is the highest state in the documented range and indicates substantial review risk.

## 13.5 Re-Running Checks

A reviewer can re-run the integrity checks. This supports rule changes and re-evaluation after claim information is corrected. The source does not specify a retention detail beyond storing verification results associated with the expense and created in time sequence.

---

# 14. Duplicate Receipt Detection

## 14.1 Exact File Hash

The system computes a SHA-256 hash for each uploaded file. If the same file hash occurs on another claim, it represents a strong exact-file duplicate match.

## 14.2 Invoice Number Match

Invoice duplication is recognized when the invoice number already appears on another claim. The source adds corroborating vendor, amount, and date information to reduce false positives.

## 14.3 Perceptual Similarity

The system also computes a 64-bit dHash perceptual hash. A visual distance of at most 5 is considered similar, but the engine combines this with:

- matching vendor; and
- matching amount.

This combination prevents every visually similar scanned document from being automatically classified as duplicate.

## 14.4 Duplicate Match Levels

| Level | Evidence |
|---|---|
| `EXACT_FILE` | Same SHA-256 file |
| `INVOICE` | Matching invoice number with corroborating claim data |
| `PERCEPTUAL` | dHash distance ≤ 5 plus matching vendor and amount |

## 14.5 DuplicateMatch Records

The system records a match between source and matched expenses. It stores the level, human-readable reason, and score. A unique constraint prevents duplicate match records for the same source, target, and level.

---

# 15. Receipt Authenticity Gate

## 15.1 Purpose

The receipt authenticity gate is the first operation performed for every upload. It determines whether a file is a receipt, invoice, or payment proof before the file is stored. The gate is separate from OCR and integrity checking.

## 15.2 AI Providers

The default provider is Google Gemini 2.5 Flash. OpenAI and OpenRouter vision models are optional alternatives. The provider returns:

- document type;
- confidence;
- visible evidence or signals; and
- reason.

The application also supports:

- `auto` provider selection;
- Gemini;
- OpenAI;
- OpenRouter;
- heuristic-only operation;
- disabled gate operation.

In `auto` mode, Gemini is tried first, then OpenAI, then OpenRouter, then offline heuristics.

## 15.3 Document Status

The receipt document check has three outcomes:

| Status | Meaning |
|---|---|
| `VERIFIED` | A receipt or payment proof was clearly identified |
| `UNVERIFIED` | The result was inconclusive and requires manual review |
| `REJECTED` | The file was clearly not a receipt |

## 15.4 Rejection Behavior

Clear non-receipts include:

- resumes/CVs;
- marksheets;
- ID cards;
- certificates;
- letters;
- quotations;
- bank statements;
- contracts; and
- photographs.

When such a document is identified above the rejection threshold:

1. the route returns HTTP 422;
2. the code is `NOT_A_RECEIPT`;
3. the file is not stored;
4. no receipt row is created; and
5. the rejection is recorded through `RECEIPT_REJECTED` audit data.

## 15.5 Inconclusive Files

If the gate cannot classify a file conclusively, the file may be accepted as `UNVERIFIED`. Reviewers see a visible warning and can make a manual determination.

## 15.6 Offline and Failure Behavior

With no API key, the application runs a local heuristic check over OCR text. Obvious non-receipts can still be blocked offline.

If an AI call fails, the system falls back to heuristics unless `RECEIPT_AI_FAIL_CLOSED` is enabled. Fail-open/offline behavior means upload may proceed when heuristics do not identify a clear issue. Fail-closed behavior is stricter and requires the configured AI to reach a conclusive result.

Only the file being checked is sent to the provider. The source states that no other application data is sent.

## 15.7 Provider and Privacy Dependencies

The provider selection depends on external keys and availability:

- Gemini key;
- OpenAI key;
- OpenRouter key;
- timeout;
- confidence threshold;
- fallback models; and
- provider failure settings.

OpenRouter free vision models can experience upstream 429 or 503 responses. The platform may cascade through configured free vision models within the same timeout.

---

# 16. Receipt Storage and OCR

## 16.1 Upload Workflow

For each upload:

1. the expense form obtains a short-lived upload context;
2. `/api/receipts/upload` validates the session and event write permission;
3. file size is checked at 4 MB;
4. the signature is checked for JPEG, PNG, WebP, or PDF;
5. SHA-256 and dHash values are computed;
6. OCR runs for images;
7. the authenticity gate examines the file;
8. accepted files are stored locally or with Cloudinary;
9. a `Receipt` record is created; and
10. submission runs the integrity engine against the receipt evidence.

## 16.2 Storage

Local storage is the default development mode. Receipts are stored under `.data/receipts`, outside the public folder. Files are not exposed through a publicly accessible static URL.

Authenticated downloads use `/api/receipts/[id]`. The route checks access and allows viewers only to open receipts attached to verified expenses.

Cloudinary is supported for serverless deployments. Cloudinary credentials and folder settings are configured through environment variables.

If cloud upload fails, the source says the application can visibly warn and fall back to local storage. Local fallback is unsuitable for ephemeral serverless deployments where the filesystem does not persist.

## 16.3 OCR

Tesseract.js extracts image text and suggests:

- vendor;
- invoice number;
- date;
- amount; and
- tax.

OCR is heuristic. It may misread totals or tax values, so the extracted values remain suggestions that must be confirmed manually.

PDFs are stored for review but are not OCR-processed.

## 16.4 OCR Configuration

OCR settings include:

- enabled/disabled state;
- language;
- cache path;
- trained-data prefix.

Tesseract uses `eng.traineddata` as the documented language source. On the first use in a deployment where data is not prepackaged, it downloads trained data into the OS temp directory or the configured cache path.

## 16.5 Receipt Delivery

The authenticated receipt route prevents direct public access. It also applies event and expense visibility rules. With Cloudinary storage, it redirects to the delivery URL. Images use the `image` resource type and PDFs use `raw`.

---

# 17. Append-Only Ledger and Corrections

## 17.1 Ledger Purpose

The ledger is the append-only financial record of approved movement and financial recognition. It associates each entry with an event and a reference ID.

## 17.2 Transaction Types

The documented ledger types are:

| Type | Purpose |
|---|---|
| `CONTRIBUTION` | Funding entering an event |
| `EXPENSE` | Approved expenditure |
| `CORRECTION` | Delta record correcting a prior position |
| `REFUND` | Return of funds |
| `SETTLEMENT` | Informational settlement payout record |
| `ADJUSTMENT` | Other ledger adjustment |

## 17.3 Append-Only Enforcement

PostgreSQL triggers reject updates and deletes:

- `ledger_entry_no_update`;
- `ledger_entry_no_delete`.

The service layer also avoids update and delete APIs. Corrections are implemented as new entries rather than edits.

## 17.4 Signed Entries

Ledger entries have a signed paise amount. The source explains that contributions and approved expenses post entries, while corrections append a delta. Settlements post informational entries and do not change the net position because the expense has already been recognized.

## 17.5 Correction Behavior

When an expense or ledger record needs correction:

1. the original record is not edited;
2. a new correction expense or ledger entry is created;
3. the correction references the original; and
4. the ledger records the delta rather than replacing history.

This design preserves the original and exposes both the current state and the reason for change.

---

# 18. Settlement Workflow

## 18.1 One Settlement per Expense

The `Settlement` model uses a unique expense ID, so there is one settlement per expense.

A settlement stores:

- event;
- organizer;
- expense;
- approved amount;
- status;
- approval information;
- payment information;
- notes; and
- timestamps.

## 18.2 Lifecycle

The documented lifecycle is:

```text
PENDING
   |
   +--> APPROVED --> PAID
   |
   +--> REJECTED
```

## 18.3 Approval

An administrator approves the settlement and records the approval:

- approving user;
- approval timestamp;
- approved amount; and
- notes if provided.

## 18.4 Payment

An administrator or authorized payer records a payment separately. Payment is distinct from approval. The payer and payment timestamp are stored.

## 18.5 Optimistic Concurrency

Settlement changes use optimistic concurrency guards. This prevents a settlement from being changed incorrectly due to stale state or overlapping operations. The source names this requirement but does not provide implementation identifiers.

## 18.6 Visibility

| Role | Settlement visibility |
|---|---|
| Administrator | All settlement records |
| Organizer | Own settlement records |
| Viewer | Aggregate position only |

CSV export access follows the same boundary.

---

# 19. Predictive Budget Intelligence

## 19.1 Explainability Principle

VeriFund's forecast is deliberately explainable. It does not hide the result behind a black-box model. Instead, it exposes:

- method;
- confidence;
- progress;
- component weights;
- per-category predictions;
- overrun warning; and
- saved forecast inputs.

## 19.2 Spending Window

The spending window begins 14 days before the event and ends on the event end date.

Progress is clamped between 5% and 100%. This prevents extremely early or late timing from producing values outside the display range.

## 19.3 Commitment Baseline

The commitment baseline combines:

```text
approved spend
+ expected value of claims under review
+ planned but unsubmitted category spend
```

## 19.4 Expected Pending Value

The system applies the following expected-value weights:

| Expense state | Expected value weight |
|---|---:|
| Pending | 60% |
| Under review | 50% |
| Flagged | 30% |

Approved spend is counted separately and is not duplicated through the pending weights.

## 19.5 Run-Rate Projection

Run-rate equals approved spend divided by elapsed spending-window progress. The run-rate projection is applied only after at least 15% of the window has elapsed.

This reduces the instability of projecting a full event value from a very small early period.

## 19.6 Historical Calibration

Historical category behavior uses the actual/allocation ratio from completed events.

Historical calibration is applied only when a category has at least two comparable samples.

This allows repeated category behavior to influence the forecast while preventing a category with too little history from determining the result.

## 19.7 Blend

The documented blend weights are:

| Component | Weight |
|---|---:|
| Run-rate | 0.55 |
| Baseline | 0.45 |
| Historical | 0.30, normalized |

The result is floored at approved spend plus expected pending value.

The formula ensures that the forecast does not fall below the approved and currently expected commitments.

## 19.8 Completed Events

For completed events, the prediction becomes:

```text
actual spend + expected pending claims
```

The forecast is no longer a run-rate projection because the event window has ended.

## 19.9 Worked Example

For an event halfway through its spending window:

- approved spend: ₹40,000;
- expected pending: ₹5,000;
- planned remaining: ₹20,000;
- progress: 50%.

The commitment baseline is:

```text
40,000 + 5,000 + 20,000 = ₹65,000
```

The run-rate is:

```text
40,000 / 50% = ₹80,000
```

The blend is:

```text
(80,000 × 0.55 + 65,000 × 0.45) / 1.00
= ₹73,250
```

The floor is:

```text
40,000 + 5,000 = ₹45,000
```

The predicted final value is ₹73,250 because it is above the floor.

If comparable completed categories meet the two-sample requirement, historical estimates join the blend at weight 0.30.

## 19.10 Forecast Outputs

The UI presents:

- method;
- confidence;
- progress;
- run-rate and baseline components;
- category forecasts;
- overrun warnings;
- total predicted overrun.

Saved forecasts include input and category JSON and can appear in reports.

---

# 20. Reporting and CSV Exports

## 20.1 Dashboard Reporting

The dashboard includes:

- budget utilization;
- category spend;
- cashflow;
- alerts.

The data is presented to users in accordance with their role and event access.

## 20.2 Event Report

An event report combines:

- income;
- category allocations;
- expense status;
- settlement position; and
- forecast.

The report may include saved forecast information and role-scoped financial information.

## 20.3 Export Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/export/expenses?eventId=...` | Expense register |
| `GET /api/export/contributions?eventId=...` | Contribution register |
| `GET /api/export/ledger?eventId=...` | Ledger register |
| `GET /api/export/settlements?eventId=...` | Settlement register |

## 20.4 Export Rules

- all export endpoints require an authenticated session;
- event access is checked;
- viewer expense exports include verified claims only;
- ledger settlement rows are administrator-only;
- administrators see all settlements;
- organizers see only their own settlement records;
- viewers receive 403 for settlement exports.

CSV files use UTF-8 with BOM and plain decimal rupee amounts.

---

# 21. Administration, Users, and Audit

## 21.1 User Management

Administrators can:

- view users;
- change roles; and
- deactivate accounts.

Role changes are server-side actions and are constrained by validation.

## 21.2 Verification Configuration

Administrators edit verification rules under Settings → Verification. Configuration includes enabled state, weight, and parameters.

## 21.3 Audit Trail

The audit trail records:

- logins;
- uploads;
- changes;
- reviews;
- settlements;
- exports; and
- configuration updates.

Audit records include actor, event, action, entity type, entity ID, description, metadata, and creation time.

Receipt rejection is also audited as `RECEIPT_REJECTED`, even though the rejected file is not stored and no receipt row is created.

## 21.4 Security-Sensitive Account Actions

Users can change passwords and revoke sessions. Sign-out and session revocation take effect through the database-backed session system.

Before production use, seeded accounts should be changed or removed.

---

# 22. Authentication, Sessions, and Authorization

## 22.1 Password Security

Passwords are hashed with bcrypt using cost 12. The application does not store plain-text passwords.

## 22.2 Session Tokens

VeriFund creates 256-bit random session tokens. It stores only SHA-256 hashes in the database.

This design means the application does not depend on a signing secret for session identity. The cookie carries a random token, and the server looks up its hash.

The session cookie is:

- `httpOnly`;
- `sameSite=lax`;
- `secure` in production;
- seven days in lifetime.

## 22.3 Session Revocation

Because sessions are database-backed:

- account deactivation can take effect immediately;
- sign-out of other sessions can take effect immediately;
- middleware cannot bypass the session lookup;
- expired sessions are not accepted.

## 22.4 Middleware and Authorization

Middleware only redirects requests that do not have a session cookie. It is not the authorization boundary.

Server actions and route handlers recheck:

- user;
- role;
- active status;
- event membership;
- write permission; and
- review permission.

The UI hiding a control is not the security control. Access must be enforced at the server.

## 22.5 Authorization Functions

The source identifies the following authorization patterns:

- `requireAdmin`;
- `requireEventAccess`;
- `assertEventWrite`;
- `assertEventReview`.

These functions ensure that domain operations are tied to the requested event and capability.

---

# 23. Operational Workflows

## 23.1 Budget Setup

An administrator:

1. creates or activates an event;
2. assigns the total budget;
3. creates category allocations;
4. assigns planned values;
5. creates team memberships; and
6. opens event operations.

## 23.2 Contribution Recording

An authorized organizer or administrator:

1. selects the event;
2. enters contributor information;
3. records the amount and type;
4. adds a description if needed;
5. submits the contribution; and
6. allows the contribution to appear in the ledger and event financial position.

## 23.3 Expense Submission and Review

An organizer:

1. opens the expense form;
2. selects a category;
3. enters vendor and transaction details;
4. uploads receipts;
5. reviews OCR suggestions;
6. confirms or edits fields;
7. submits the expense.

The engine:

1. computes the risk score;
2. applies rules;
3. stores verification results;
4. updates claim status; and
5. presents review suggestions.

The administrator:

1. examines triggered rules;
2. opens receipts;
3. confirms document authenticity;
4. approves, rejects, or requests correction.

## 23.4 Settlement Payment

After approval:

1. the settlement is created;
2. an administrator approves it;
3. the approved amount is recorded;
4. a payer records the payment;
5. the status becomes `PAID`;
6. an informational ledger entry may be appended.

## 23.5 Reporting

Stakeholders receive role-appropriate:

- dashboard summaries;
- event reports;
- exports;
- settlement positions;
- forecasts;
- expense status.

---

# 24. Testing Strategy

## 24.1 Test Scope

The Vitest suite covers pure business logic and does not require a database.

| Test file | Coverage |
|---|---|
| `src/lib/money.test.ts` | Rupee parsing, paise formatting, allocation and overflow guards |
| `src/lib/finance/calc.test.ts` | Correction deltas, category spend, utilization, expected pending value, settlement totals |
| `src/lib/integrity/engine.test.ts` | SHA-256 matching, perceptual hash guardrails, anomaly rules, disabled rules, score thresholds |
| `src/lib/intelligence/forecast.test.ts` | Complete-event forecasts, early-window behavior, run-rate blending, historical calibration, overruns, historical comparisons |
| `src/lib/validation.test.ts` | Password strength, confirmation, role restrictions, email normalization, amounts and tax validation |

## 24.2 Testing Benefits

The suite focuses on deterministic functions. This allows financial and integrity behavior to be tested without database setup.

Financial tests verify that integer calculations and correction deltas are correct. Integrity tests verify that duplicate and anomaly checks behave according to their thresholds and configuration. Forecast tests verify that early and completed event behavior follows the documented methodology.

## 24.3 Recommended Validation Sequence

The source recommends:

```bash
npm run test
npm run typecheck
npm run build
```

Before deployment, `build` verifies the production compile and generates the Prisma client.

---

# 25. Installation and Local Operation

## 25.1 Prerequisites

- Node.js 20 LTS or newer;
- npm 10 or newer;
- Docker recommended for PostgreSQL; or
- an existing PostgreSQL 14 or newer instance.

## 25.2 PostgreSQL

The default environment expects PostgreSQL on port 5433 with database, user, and password set to `verifund`.

```bash
docker run -d --name verifund-postgres \
  -e POSTGRES_USER=verifund \
  -e POSTGRES_PASSWORD=verifund \
  -e POSTGRES_DB=verifund \
  -p 5433:5432 \
  -v verifund_pgdata:/var/lib/postgresql/data \
  postgres:16-alpine
```

An existing container can be started with:

```bash
docker start verifund-postgres
```

## 25.3 Install and Configure

```bash
npm install
Copy-Item .env.example .env
```

The default URLs use the local PostgreSQL instance.

| Variable | Local purpose |
|---|---|
| `DATABASE_URL` | Runtime database connection |
| `DIRECT_URL` | Prisma migrations/direct connection |
| `AUTH_SECRET` | Deployment reservation; no signing dependency in current session implementation |
| `NEXT_PUBLIC_APP_URL` | Public application URL |
| `RECEIPT_STORAGE` | Local or Cloudinary |
| `LOCAL_STORAGE_DIR` | Local receipt folder |
| `OCR_ENABLED` | Enable or disable Tesseract |
| `OCR_LANG` | OCR language |
| `RECEIPT_AI_PROVIDER` | Provider or offline mode |

## 25.4 Database Setup

```bash
npm run db:deploy
npm run db:seed
```

Or:

```bash
npm run setup
```

The seed is rerunnable and truncates application tables with identity reset before inserting fresh demo records.

## 25.5 Start the Application

```bash
npm run dev
```

Open `http://localhost:3000`.

## 25.6 Demo Accounts

| Role | Email | Password | Intended use |
|---|---|---|---|
| Admin | `admin@verifund.dev` | `Admin@1234` | Review, budgets, settlements, users, audit, rules |
| Organizer | `priya@verifund.dev` | `Organizer@1234` | Expense submission, OCR, reallocations |
| Viewer | `viewer@verifund.dev` | `Viewer@1234` | Verified expenses and aggregate reports |

Additional organizer accounts use `Organizer@1234`.

Demo credentials must be changed or removed before production use.

## 25.7 Seeded Dataset

| Entity | Count |
|---|---:|
| Users | 7 |
| Events | 6 |
| Event memberships | 19 |
| Expenses | 46 |
| Receipts | 21 |
| Contributions | 15 |
| Ledger entries | 69 |
| Settlements | 32 |
| Verification results | 23 |
| Duplicate matches | 6 |
| Forecasts | 2 |
| Pending reallocation requests | 1 |
| Verification rules | 10 |
| Audit entries | 34 |

Seeded events include active, draft, and completed examples. The completed 2025 events support historical forecast calibration.

---

# 26. Deployment Architecture

## 26.1 Local or Self-Hosted Deployment

A self-hosted deployment uses:

- a persistent PostgreSQL instance;
- a persistent `.data/receipts` volume for local receipt storage;
- a TLS reverse proxy;
- production session cookies;
- migrated database schema;
- application startup with `npm run start`.

Both PostgreSQL and receipt storage should be backed up.

## 26.2 Vercel Deployment

Vercel can host the Next.js application. PostgreSQL and receipt storage must remain outside the ephemeral Vercel filesystem.

The recommended hosted architecture is:

```text
Browser
  |
  v
Vercel Next.js application
  |
  +--> Hosted PostgreSQL
  |
  +--> Cloudinary receipt storage
  |
  +--> Optional Gemini/OpenAI/OpenRouter vision provider
```

## 26.3 Hosted PostgreSQL

The source recommends Neon but identifies Supabase, Railway, and Render as alternatives.

The deployment needs:

- a pooled runtime URL for `DATABASE_URL`;
- a direct/unpooled URL for `DIRECT_URL`;
- SSL mode requirements;
- appropriate Supabase transaction-pooler settings if applicable.

Migrations are applied from the direct URL.

## 26.4 Cloudinary Receipt Storage

Cloudinary is required for serverless receipt persistence. It avoids reliance on ephemeral serverless storage.

Required variables include:

- `CLOUDINARY_CLOUD_NAME`;
- `CLOUDINARY_API_KEY`;
- `CLOUDINARY_API_SECRET`;
- `CLOUDINARY_FOLDER`.

With Cloudinary, `/api/receipts/[id]` redirects to a delivery URL after authorization. Seeded receipt images are uploaded to Cloudinary if the seed process runs with Cloudinary configured.

## 26.5 Vercel Upload Constraints

Vercel's Hobby plan accepts request bodies up to 4.5 MB. VeriFund reduces the receipt cap to 4 MB. Larger uploads may receive a platform 413 before reaching the application.

The upload route declares a 60-second maximum duration. OCR can run in the Node.js runtime and cache trained data in `/tmp` or a configured cache location.

The Next.js configuration traces `tesseract.js` and `tesseract.js-core` into the upload function bundle.

## 26.6 Vercel Environment Variables

The production environment requires:

- `DATABASE_URL`;
- `DIRECT_URL`;
- `NEXT_PUBLIC_APP_URL`;
- `RECEIPT_STORAGE=cloudinary`;
- Cloudinary credentials and folder;
- OCR settings;
- an optional receipt AI key.

The source also identifies `OPENROUTER_API_KEY` as a supported production gate provider.

## 26.7 Deployment Process

The documented process is:

1. create hosted PostgreSQL;
2. create Cloudinary storage;
3. set production shell variables;
4. deploy migrations;
5. optionally seed demo data;
6. push code to the main branch;
7. import the repository into Vercel;
8. configure environment variables;
9. deploy;
10. smoke-test authentication, receipt upload, OCR, Cloudinary, AI gate, receipt access, and expense approval.

The source cautions against running `npm run db:seed` on a database that already contains important data because it truncates every application table.

---

# 27. Production Operations and Smoke Testing

## 27.1 Build and Migration

For local or self-hosted production:

```bash
npm install
npm run db:deploy
npm run build
npm run start
```

`npm run build` generates the Prisma client and performs `next build`. Migrations should be applied separately rather than relying on development migrations.

## 27.2 Recommended Smoke Test

The production smoke test should verify:

- user login;
- database connectivity;
- receipt upload;
- OCR or offline OCR fallback;
- Cloudinary upload;
- receipt authenticity gate;
- authenticated receipt preview;
- expense approval;
- ledger trigger behavior.

## 27.3 Production Checklist

- Replace or delete all seeded demo users.
- Set a strong database password.
- Restrict database network access.
- Set `NODE_ENV=production`.
- Configure Cloudinary or persistent local storage.
- Verify audit logging.
- Verify database backups.
- Confirm ledger triggers exist after migration.
- Run test, typecheck, and build on the release commit.
- Confirm HTTPS so secure session cookies operate.
- Set `NEXT_PUBLIC_APP_URL` to the deployed HTTPS URL.

## 27.4 Backup Scope

The backup scope consists of:

- PostgreSQL database;
- local receipt volume, if local storage is used;
- or the Cloudinary account and configuration.

The application should not rely on only one of these two storage domains.

---

# 28. Security Controls

## 28.1 Password and Session Security

- bcrypt cost 12;
- 256-bit random session tokens;
- SHA-256 token hashes in database;
- `httpOnly` and `sameSite=lax` cookie;
- secure cookies in production;
- seven-day cookie lifetime;
- immediate session deactivation and revocation.

## 28.2 Server-Side Authorization

Server actions and route handlers recheck identity, role, and event membership. The application does not treat hidden UI controls as the security boundary.

## 28.3 Upload Validation

Uploads validate file signatures rather than trusting the MIME header. Accepted signatures are limited to JPEG, PNG, WebP, and PDF.

## 28.4 Storage Security

Receipt keys are path-checked on read to prevent traversal. Receipt delivery is authenticated.

Viewers cannot retrieve pending or flagged receipts simply by guessing an ID.

## 28.5 Export and Settlement Restrictions

CSV exports apply role scoping:

- viewers receive only verified expense exports;
- ledger settlement rows are administrator-only;
- settlements export according to admin, organizer, or viewer privileges.

## 28.6 Ledger Immutability

Ledger immutability is enforced through both application design and PostgreSQL triggers. The service layer exposes no update/delete ledger API.

## 28.7 Monetary Validation

The system rejects negative, invalid, over-precise, or oversized amounts. Integer paise storage prevents floating-point drift.

## 28.8 AI Provider Data Limitations

The source states that only the file being checked is sent to the AI provider. It does not send the rest of the application data. Provider availability and privacy should still be considered when choosing Gemini, OpenAI, or OpenRouter.

---

# 29. Known Limitations

## 29.1 OCR Accuracy

OCR is heuristic and can misread totals or tax values. Every OCR suggestion requires manual confirmation.

## 29.2 PDF Processing

PDF receipts are stored but are not OCR-processed.

## 29.3 Integrity Engine Scope

The integrity engine is rule-based and not a machine-learning fraud classifier. It may miss unknown patterns and may produce false positives under unusual but legitimate behavior.

## 29.4 Forecast Limitations

Forecasts are projections, not guarantees. Historical calibration requires at least two comparable completed events.

## 29.5 Local Storage in Serverless Environments

Local receipt storage is unsuitable for ephemeral serverless filesystems. Cloudinary or another durable receipt store should be used on Vercel.

## 29.6 Upload Size

The 4 MB upload cap is conservative and keeps uploads under Vercel's Hobby-plan 4.5 MB request limit.

## 29.7 Demo Accounts

Demo login buttons assume that seeded accounts still exist with their default passwords. They can become invalid if the database is reseeded or credentials are changed.

## 29.8 External Provider Availability

Gemini, OpenAI, and OpenRouter depend on external connectivity and availability. OpenRouter free endpoints can return 429 or 503 responses.

## 29.9 Authentication Secret

Although `AUTH_SECRET` is present in configuration, the documented session implementation uses random tokens and SHA-256 hashes. It does not depend on the signing secret for session identity.

---

# 30. Findings and Observations

## 30.1 Strong Financial Traceability

The combination of integer paise, unique references, event relationships, ledger entries, receipts, audit logs, and settlements creates a strong traceability model.

## 30.2 Human Judgment Preserved

The integrity engine is not treated as an authority. Risk scores, flags, and explanations support human review. A passed claim still requires approval.

## 30.3 Explainable Intelligence

The forecast exposes every major input and blend weight. This is more transparent than an opaque predicted value and allows stakeholders to understand whether the result is driven by run-rate, baseline commitments, or historical behavior.

## 30.4 Append-Only Accounting

The append-only ledger and linked corrections preserve historical state. This is an important control for events that may need to revisit original decisions.

## 30.5 Role and Event Scoping

Authorization is designed around role and event membership. The source also emphasizes server-side enforcement and role-scoped exports.

## 30.6 Receipt Security as a Pipeline

Receipt handling is not limited to storage. It includes signature validation, hashing, OCR, authenticity classification, storage, access control, and audit. This pipeline gives evidence handling more depth than a simple file upload.

## 30.7 Deployment Readiness

The source provides explicit paths for Docker, local operation, Vercel, hosted PostgreSQL, Cloudinary, migrations, and backups. This improves reproducibility for both academic and production-like environments.

## 30.8 Areas Requiring Policy

The source does not define every institutional policy. Examples include:

- who may edit a verified expense;
- whether a rejected claim can be resubmitted under its original reference;
- how long audit records are retained;
- how corrections change category spend;
- formal settlement rejection criteria;
- formal event lifecycle transition rules.

These areas require institution-specific policy or implementation review beyond the source document.

---

# 31. Conclusion

VeriFund is a comprehensive event finance platform that joins budget planning, contributions, expense management, document verification, integrity review, ledger accounting, settlements, forecasting, reporting, and administration.

Its principal strength is its control model: every financial record is associated with an event and, where relevant, a category or user. Money is represented in integer paise. Integrity decisions are explainable and configurable. Receipts pass through storage, OCR, and authenticity checks. Ledger changes are append-only and database-protected. Role and event access are enforced at the server.

The receipt authenticity gate extends traditional OCR and duplicate detection by checking whether the uploaded file is a genuine receipt or invoice before storage. The integrity engine then evaluates the expense using deterministic rules. Human reviewers remain responsible for final decisions.

The forecast model is intentionally transparent. It combines an approved-spend/run-rate view, a baseline of commitments and planned spending, and historical category behavior when enough comparable data exists. It exposes the inputs and component weights and is clearly labeled as a projection.

The platform is suitable as an academic and operational mini-project reference, but its production use requires additional institutional policy decisions, secure configuration, credential rotation, database and receipt backups, and replacement of seeded demo accounts.

The source explicitly acknowledges limitations in OCR accuracy, PDF OCR, rule-based fraud detection, forecast guarantees, local serverless storage, upload size, and external AI provider availability. These constraints should be visible to stakeholders so they do not interpret automated checks as definitive or forecasts as fixed outcomes.

---

# 32. References and Source Documentation

## Primary Source

- `README.md` — VeriFund project documentation, including:
  - feature highlights;
  - architecture;
  - data model summary;
  - setup and deployment;
  - demo accounts and seed data;
  - role permissions;
  - receipt flow;
  - forecast methodology;
  - exports;
  - testing;
  - security;
  - known limitations.

## Related Project Files

- `package.json` — package names and scripts.
- `.env.example` — documented environment configuration.
- `prisma/schema.prisma` — Prisma models, enums, indexes, and relationship structure.
- `src/lib/money.ts` — rupee and paise handling.
- `src/lib/integrity/engine.ts` — integrity engine implementation.
- `src/lib/intelligence/forecast.ts` — forecast methodology implementation.
- `src/lib/receipts/document-check.ts` — receipt authenticity provider and fallback logic.
- `src/lib/receipts/ocr.ts` — OCR behavior.
- `src/lib/receipts/storage.ts` — local and Cloudinary storage.
- `prisma/migrations/` — database migration and ledger trigger history.

## Terms Used in This Report

| Term | Meaning |
|---|---|
| Paise | Integer minor unit used by VeriFund to store and calculate INR amounts |
| Claim | An expense submitted for verification and possible approval |
| Integrity engine | Deterministic rule system that calculates claim risk |
| Verification result | Stored score and triggered-rule outcome for an expense |
| Ledger | Append-only financial record |
| Settlement | Reimbursement record for an approved expense |
| Document gate | Receipt authenticity classification process |
| OCR | Optical character recognition that extracts suggested text fields |
| Forecast | Explainable projected final event expenditure |
| Event access | Role and membership-based authorization to an event |
| Pooled URL | Database connection suitable for application runtime |
| Direct URL | Unpooled database connection suitable for migrations |

---

**End of Report**
