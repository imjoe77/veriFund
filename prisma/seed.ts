/* eslint-disable no-console */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import sharp from "sharp";

import { computeCategorySpend, PENDING_PROBABILITY, type ExpenseLike } from "../src/lib/finance/calc";
import { formatINR } from "../src/lib/money";
import { DEFAULT_RULES, evaluateIntegrity, type HistoryExpense } from "../src/lib/integrity/engine";
import {
  forecastBudget,
  historicalCategoryRatios,
  type HistoricalEvent,
} from "../src/lib/intelligence/forecast";
import { perceptualHash, sha256, storeReceiptFile } from "../src/lib/receipts/storage";

const prisma = new PrismaClient();

const rs = (rupees: number) => rupees * 100;
const d = (value: string) => new Date(`${value}T00:00:00.000+05:30`);

const TABLES = [
  "Notification",
  "LedgerEntry",
  "DuplicateMatch",
  "VerificationResult",
  "Settlement",
  "Receipt",
  "Expense",
  "Contribution",
  "ReallocationRequest",
  "BudgetForecast",
  "BudgetAllocation",
  "EventMember",
  "AuditLog",
  "Event",
  "VerificationRule",
  "Session",
  "User",
];

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function renderReceiptSvg(input: {
  vendor: string;
  invoice: string;
  date: string;
  amountPaise: number;
  lineItems?: Array<{ label: string; amountPaise: number }>;
}): Promise<Buffer> {
  const items =
    input.lineItems ??
    [
      { label: "Event services", amountPaise: Math.round(input.amountPaise * 0.82) },
      { label: "GST (18%)", amountPaise: Math.round(input.amountPaise * 0.18) },
    ];
  const itemRows = items
    .map(
      (item, index) => `
      <text x="60" y="${470 + index * 34}" font-family="Arial, Helvetica, sans-serif" font-size="19" fill="#334155">${escapeXml(item.label)}</text>
      <text x="580" y="${470 + index * 34}" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="19" fill="#0f172a">${formatINR(item.amountPaise)}</text>`,
    )
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="900" viewBox="0 0 640 900">
    <rect width="640" height="900" fill="#ffffff"/>
    <rect x="24" y="24" width="592" height="852" fill="none" stroke="#e2e8f0" stroke-width="2" rx="12"/>
    <rect x="24" y="24" width="592" height="110" fill="#111827" rx="12"/>
    <text x="60" y="82" font-family="Arial, Helvetica, sans-serif" font-size="26" font-weight="bold" fill="#ffffff">${escapeXml(input.vendor)}</text>
    <text x="60" y="110" font-family="Arial, Helvetica, sans-serif" font-size="14" fill="#cbd5e1">TAX INVOICE · VeriFund demo document</text>
    <text x="60" y="180" font-family="Arial, Helvetica, sans-serif" font-size="15" fill="#64748b">Invoice number</text>
    <text x="60" y="205" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="bold" fill="#0f172a">${escapeXml(input.invoice)}</text>
    <text x="360" y="180" font-family="Arial, Helvetica, sans-serif" font-size="15" fill="#64748b">Invoice date</text>
    <text x="360" y="205" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="bold" fill="#0f172a">${escapeXml(input.date)}</text>
    <line x1="60" y1="240" x2="580" y2="240" stroke="#e2e8f0" stroke-width="2"/>
    <text x="60" y="285" font-family="Arial, Helvetica, sans-serif" font-size="15" fill="#64748b">Billed to</text>
    <text x="60" y="312" font-family="Arial, Helvetica, sans-serif" font-size="19" fill="#0f172a">Student Events Committee</text>
    <text x="60" y="338" font-family="Arial, Helvetica, sans-serif" font-size="17" fill="#475569">Pune Institute of Technology</text>
    <line x1="60" y1="375" x2="580" y2="375" stroke="#e2e8f0" stroke-width="2"/>
    <text x="60" y="415" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="bold" fill="#64748b">DESCRIPTION</text>
    <text x="580" y="415" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="bold" fill="#64748b">AMOUNT</text>
    ${itemRows}
    <line x1="60" y1="600" x2="580" y2="600" stroke="#e2e8f0" stroke-width="2"/>
    <text x="60" y="645" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="bold" fill="#0f172a">TOTAL</text>
    <text x="580" y="645" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="26" font-weight="bold" fill="#0f172a">${formatINR(input.amountPaise)}</text>
    <text x="60" y="700" font-family="Arial, Helvetica, sans-serif" font-size="15" fill="#64748b">Payment mode: UPI / Bank transfer</text>
    <text x="60" y="730" font-family="Arial, Helvetica, sans-serif" font-size="15" fill="#64748b">GSTIN: 27ABCDE1234F1Z5</text>
    <text x="60" y="800" font-family="Arial, Helvetica, sans-serif" font-size="13" fill="#94a3b8">This is a demonstration document generated for the VeriFund demo environment.</text>
    <text x="60" y="824" font-family="Arial, Helvetica, sans-serif" font-size="13" fill="#94a3b8">No real financial information is contained in this receipt.</text>
  </svg>`;

  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}

type ReceiptArtifact = {
  sha256: string;
  phash: string | null;
  storageProvider: "local" | "cloudinary";
  storageKey: string;
  fileName: string;
  sizeBytes: number;
};

async function buildReceipt(input: {
  slug: string;
  vendor: string;
  invoice: string;
  date: string;
  amount: number;
  variant?: boolean;
}): Promise<ReceiptArtifact> {
  let buffer = await renderReceiptSvg({ ...input, amountPaise: rs(input.amount) });
  if (input.variant) {
    buffer = await sharp(buffer).resize(480).jpeg({ quality: 58 }).toBuffer();
  }
  const fileName = `${input.slug}${input.variant ? "-copy" : ""}.jpg`;
  const digest = sha256(buffer);
  // Uses local storage by default, or Cloudinary when RECEIPT_STORAGE=cloudinary
  // (required when the seeded database will be used on a serverless host).
  const stored = await storeReceiptFile({
    buffer,
    mimeType: "image/jpeg",
    fileName,
    sha256: digest,
  });
  if (stored.warning) console.warn(`[seed] ${stored.warning}`);
  return {
    sha256: digest,
    phash: await perceptualHash(buffer),
    storageProvider: stored.storageProvider,
    storageKey: stored.storageKey,
    fileName,
    sizeBytes: buffer.length,
  };
}

type SeededUser = { id: string; name: string; role: string };

async function main() {
  console.log("Resetting demo data…");
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES.map((table) => `"${table}"`).join(", ")} RESTART IDENTITY CASCADE`,
  );

  console.log("Seeding users…");
  const passwordHashes = {
    admin: await bcrypt.hash("Admin@1234", 10),
    organizer: await bcrypt.hash("Organizer@1234", 10),
    viewer: await bcrypt.hash("Viewer@1234", 10),
  };

  const userSpecs = [
    { key: "admin", name: "Aarav Mehta", email: "admin@verifund.dev", role: "ADMIN" as const, hash: passwordHashes.admin },
    { key: "priya", name: "Priya Sharma", email: "priya@verifund.dev", role: "ORGANIZER" as const, hash: passwordHashes.organizer },
    { key: "rohan", name: "Rohan Iyer", email: "rohan@verifund.dev", role: "ORGANIZER" as const, hash: passwordHashes.organizer },
    { key: "ananya", name: "Ananya Rao", email: "ananya@verifund.dev", role: "ORGANIZER" as const, hash: passwordHashes.organizer },
    { key: "karan", name: "Karan Patel", email: "karan@verifund.dev", role: "ORGANIZER" as const, hash: passwordHashes.organizer },
    { key: "meera", name: "Meera Nair", email: "meera@verifund.dev", role: "ORGANIZER" as const, hash: passwordHashes.organizer },
    { key: "viewer", name: "Dr. Neha Kulkarni", email: "viewer@verifund.dev", role: "VIEWER" as const, hash: passwordHashes.viewer },
  ];

  const users: Record<string, SeededUser> = {};
  for (const spec of userSpecs) {
    const user = await prisma.user.create({
      data: {
        name: spec.name,
        email: spec.email,
        role: spec.role,
        passwordHash: spec.hash,
      },
    });
    users[spec.key] = { id: user.id, name: user.name, role: user.role };
  }

  console.log("Seeding verification rules…");
  for (const rule of DEFAULT_RULES) {
    await prisma.verificationRule.create({
      data: {
        key: rule.key,
        label: rule.label,
        description: rule.description,
        enabled: rule.enabled,
        weight: rule.weight,
        params: rule.params,
      },
    });
  }

  const createEvent = async (input: {
    name: string;
    description: string;
    location: string;
    startDate: string;
    endDate: string;
    budget: number;
    status: "DRAFT" | "ACTIVE" | "COMPLETED" | "ARCHIVED";
    allocations: Array<{ name: string; allocated: number; planned: number }>;
    organizers: string[];
    viewers?: string[];
  }) => {
    const event = await prisma.event.create({
      data: {
        name: input.name,
        description: input.description,
        location: input.location,
        startDate: d(input.startDate),
        endDate: d(input.endDate),
        totalBudgetPaise: rs(input.budget),
        status: input.status,
        createdById: users.admin.id,
        allocations: {
          create: input.allocations.map((allocation) => ({
            name: allocation.name,
            allocatedPaise: rs(allocation.allocated),
            plannedPaise: rs(allocation.planned),
          })),
        },
        members: {
          create: [
            ...input.organizers.map((key) => ({ userId: users[key].id, role: "ORGANIZER" as const })),
            ...(input.viewers ?? []).map((key) => ({ userId: users[key].id, role: "VIEWER" as const })),
          ],
        },
      },
      include: { allocations: true },
    });
    await prisma.auditLog.create({
      data: {
        actorId: users.admin.id,
        eventId: event.id,
        action: "EVENT_CREATED",
        entityType: "Event",
        entityId: event.id,
        description: `Event "${event.name}" created with a budget of ${formatINR(event.totalBudgetPaise)}.`,
        metadata: { totalBudgetPaise: event.totalBudgetPaise },
      },
    });
    await prisma.auditLog.create({
      data: {
        actorId: users.admin.id,
        eventId: event.id,
        action: "BUDGET_ALLOCATED",
        entityType: "Event",
        entityId: event.id,
        description: `Budget allocated across ${event.allocations.length} categories.`,
        metadata: { categories: event.allocations.map((allocation) => allocation.name) },
      },
    });
    return event;
  };

  console.log("Seeding events…");
  const technoverve = await createEvent({
    name: "TechnoVerve 2026",
    description:
      "Annual three-day technology festival with a hackathon, robotics arena, guest talks and a startup expo. Finances are tracked across six operating teams.",
    location: "Main Campus, Pune Institute of Technology",
    startDate: "2026-12-14",
    endDate: "2026-12-18",
    budget: 1_000_000,
    status: "ACTIVE",
    allocations: [
      { name: "Decoration", allocated: 150_000, planned: 150_000 },
      { name: "Food & Hospitality", allocated: 250_000, planned: 255_000 },
      { name: "Marketing", allocated: 125_000, planned: 120_000 },
      { name: "Technical", allocated: 250_000, planned: 240_000 },
      { name: "Transportation", allocated: 100_000, planned: 95_000 },
      { name: "Accommodation", allocated: 75_000, planned: 70_000 },
      { name: "Miscellaneous", allocated: 50_000, planned: 50_000 },
    ],
    organizers: ["priya", "rohan", "ananya", "karan", "meera"],
    viewers: ["viewer"],
  });

  const aarambh = await createEvent({
    name: "Aarambh Cultural Fest 2027",
    description:
      "The institute's flagship cultural festival with dance, music and drama competitions. Early vendor advances have been paid; the remaining programme is still being planned.",
    location: "Open Air Theatre, Pune Institute of Technology",
    startDate: "2027-01-16",
    endDate: "2027-01-18",
    budget: 450_000,
    status: "ACTIVE",
    allocations: [
      { name: "Decoration", allocated: 80_000, planned: 100_000 },
      { name: "Food & Hospitality", allocated: 160_000, planned: 200_000 },
      { name: "Marketing", allocated: 60_000, planned: 80_000 },
      { name: "Technical", allocated: 100_000, planned: 140_000 },
      { name: "Transportation", allocated: 50_000, planned: 60_000 },
    ],
    organizers: ["priya", "meera"],
    viewers: ["viewer"],
  });

  const innovatex = await createEvent({
    name: "InnovateX Hackathon 2027",
    description:
      "A 36-hour flagship hackathon planned for February 2027. Currently in draft: sponsorship conversations and the budget plan are being finalised.",
    location: "Innovation Centre, Block C",
    startDate: "2027-02-20",
    endDate: "2027-02-22",
    budget: 300_000,
    status: "DRAFT",
    allocations: [
      { name: "Food & Hospitality", allocated: 90_000, planned: 90_000 },
      { name: "Marketing", allocated: 50_000, planned: 45_000 },
      { name: "Technical", allocated: 120_000, planned: 115_000 },
      { name: "Miscellaneous", allocated: 40_000, planned: 35_000 },
    ],
    organizers: ["karan", "rohan"],
  });

  const techsprint = await createEvent({
    name: "TechSprint 2025",
    description: "Completed 2025 technology sprint. Historical baseline for category spend.",
    location: "Main Campus, Pune",
    startDate: "2025-03-08",
    endDate: "2025-03-10",
    budget: 800_000,
    status: "COMPLETED",
    allocations: [
      { name: "Decoration", allocated: 120_000, planned: 120_000 },
      { name: "Food & Hospitality", allocated: 200_000, planned: 200_000 },
      { name: "Marketing", allocated: 100_000, planned: 100_000 },
      { name: "Technical", allocated: 220_000, planned: 220_000 },
      { name: "Transportation", allocated: 80_000, planned: 80_000 },
      { name: "Accommodation", allocated: 80_000, planned: 80_000 },
    ],
    organizers: ["priya", "rohan", "karan"],
  });

  const aarambh2025 = await createEvent({
    name: "Aarambh Cultural Fest 2025",
    description: "Completed 2025 cultural festival. Closed with a modest budget overrun.",
    location: "Open Air Theatre, Pune",
    startDate: "2025-10-18",
    endDate: "2025-10-20",
    budget: 600_000,
    status: "COMPLETED",
    allocations: [
      { name: "Decoration", allocated: 100_000, planned: 100_000 },
      { name: "Food & Hospitality", allocated: 200_000, planned: 200_000 },
      { name: "Marketing", allocated: 80_000, planned: 80_000 },
      { name: "Technical", allocated: 120_000, planned: 120_000 },
      { name: "Transportation", allocated: 60_000, planned: 60_000 },
      { name: "Miscellaneous", allocated: 40_000, planned: 40_000 },
    ],
    organizers: ["priya", "meera", "ananya"],
  });

  const innovatex2025 = await createEvent({
    name: "InnovateX 2025",
    description: "Completed 2025 hackathon used as a historical comparison for the 2027 edition.",
    location: "Innovation Centre, Pune",
    startDate: "2025-02-14",
    endDate: "2025-02-16",
    budget: 400_000,
    status: "COMPLETED",
    allocations: [
      { name: "Food & Hospitality", allocated: 100_000, planned: 100_000 },
      { name: "Marketing", allocated: 70_000, planned: 70_000 },
      { name: "Technical", allocated: 160_000, planned: 160_000 },
      { name: "Miscellaneous", allocated: 70_000, planned: 70_000 },
    ],
    organizers: ["karan", "rohan"],
  });

  const allocationId = (event: { allocations: Array<{ id: string; name: string }> }, name: string) => {
    const match = event.allocations.find((allocation) => allocation.name === name);
    if (!match) throw new Error(`Missing category ${name}`);
    return match.id;
  };

  console.log("Seeding contributions…");
  const contributions: Array<{
    event: { id: string };
    reference: string;
    contributor: string;
    amount: number;
    type: "ORGANIZER" | "SPONSORSHIP" | "INSTITUTIONAL" | "DONATION" | "OTHER";
    date: string;
    description: string;
    recordedBy: string;
  }> = [
    { event: technoverve, reference: "CON-TV-001", contributor: "Pune Institute of Technology", amount: 400_000, type: "INSTITUTIONAL", date: "2026-11-20", description: "Institutional seed grant for TechnoVerve 2026", recordedBy: "priya" },
    { event: technoverve, reference: "CON-TV-002", contributor: "TechNova Solutions", amount: 300_000, type: "SPONSORSHIP", date: "2026-11-25", description: "Title sponsorship — three-year agreement", recordedBy: "priya" },
    { event: technoverve, reference: "CON-TV-003", contributor: "ByteWorks Systems", amount: 75_000, type: "SPONSORSHIP", date: "2026-12-01", description: "Hackathon track sponsorship", recordedBy: "rohan" },
    { event: technoverve, reference: "CON-TV-004", contributor: "Priya Sharma", amount: 60_000, type: "ORGANIZER", date: "2026-12-05", description: "Organizer float for vendor advances", recordedBy: "priya" },
    { event: technoverve, reference: "CON-TV-005", contributor: "PIT Alumni Association", amount: 25_000, type: "DONATION", date: "2026-12-08", description: "Alumni donation for student prizes", recordedBy: "meera" },
    { event: aarambh, reference: "CON-AR-001", contributor: "Pune Institute of Technology", amount: 200_000, type: "INSTITUTIONAL", date: "2026-12-02", description: "Cultural committee allocation", recordedBy: "priya" },
    { event: aarambh, reference: "CON-AR-002", contributor: "Sanskriti Foundation", amount: 100_000, type: "SPONSORSHIP", date: "2026-12-06", description: "Festival partner sponsorship", recordedBy: "meera" },
    { event: aarambh, reference: "CON-AR-003", contributor: "Meera Nair", amount: 50_000, type: "ORGANIZER", date: "2026-12-09", description: "Advance for decor and catering deposits", recordedBy: "meera" },
    { event: innovatex, reference: "CON-IX-001", contributor: "CodeCraft Labs", amount: 100_000, type: "SPONSORSHIP", date: "2026-12-10", description: "Early sponsorship commitment", recordedBy: "karan" },
    { event: techsprint, reference: "CON-TS-001", contributor: "Pune Institute of Technology", amount: 500_000, type: "INSTITUTIONAL", date: "2025-02-20", description: "Institutional funding", recordedBy: "priya" },
    { event: techsprint, reference: "CON-TS-002", contributor: "Orbit Systems", amount: 350_000, type: "SPONSORSHIP", date: "2025-02-24", description: "Title sponsorship", recordedBy: "rohan" },
    { event: aarambh2025, reference: "CON-AR5-001", contributor: "Pune Institute of Technology", amount: 400_000, type: "INSTITUTIONAL", date: "2025-09-25", description: "Cultural committee allocation", recordedBy: "priya" },
    { event: aarambh2025, reference: "CON-AR5-002", contributor: "Sanskriti Foundation", amount: 250_000, type: "SPONSORSHIP", date: "2025-10-01", description: "Festival partner sponsorship", recordedBy: "meera" },
    { event: innovatex2025, reference: "CON-IX5-001", contributor: "CodeCraft Labs", amount: 250_000, type: "SPONSORSHIP", date: "2025-01-18", description: "Hackathon sponsorship", recordedBy: "karan" },
    { event: innovatex2025, reference: "CON-IX5-002", contributor: "Pune Institute of Technology", amount: 170_000, type: "INSTITUTIONAL", date: "2025-01-22", description: "Institutional support", recordedBy: "karan" },
  ];

  for (const contribution of contributions) {
    const created = await prisma.contribution.create({
      data: {
        reference: contribution.reference,
        eventId: contribution.event.id,
        contributorName: contribution.contributor,
        amountPaise: rs(contribution.amount),
        type: contribution.type,
        description: contribution.description,
        contributedAt: d(contribution.date),
        recordedById: users[contribution.recordedBy].id,
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        eventId: contribution.event.id,
        transactionType: "CONTRIBUTION",
        referenceId: created.id,
        amountPaise: created.amountPaise,
        description: `Contribution from ${created.contributorName} (${created.type.toLowerCase()})`,
        createdById: users[contribution.recordedBy].id,
        createdAt: d(contribution.date),
        metadata: { reference: created.reference, type: created.type },
      },
    });
  }

  console.log("Generating receipt images…");
  const receiptArtifacts = new Map<string, ReceiptArtifact>();
  const receiptsToBuild: Array<{
    slug: string;
    vendor: string;
    invoice: string;
    date: string;
    amount: number;
    variant?: boolean;
  }> = [
    { slug: "tv-shree-ganesh", vendor: "Shree Ganesh Decorators", invoice: "TV-DEC-221", date: "02 Dec 2026", amount: 120_000 },
    { slug: "tv-annapurna", vendor: "Annapurna Caterers", invoice: "TV-CAT-889", date: "05 Dec 2026", amount: 150_000 },
    { slug: "tv-pixelworks", vendor: "PixelWorks Media", invoice: "TV-MKT-341", date: "03 Dec 2026", amount: 45_000 },
    { slug: "tv-soundlab", vendor: "SoundLab Events", invoice: "TV-TEC-552", date: "04 Dec 2026", amount: 110_000 },
    { slug: "tv-sharma-travels", vendor: "Sharma Travels", invoice: "TV-TRN-118", date: "06 Dec 2026", amount: 40_000 },
    { slug: "tv-blue-orchid", vendor: "Hotel Blue Orchid", invoice: "TV-HTL-903", date: "07 Dec 2026", amount: 55_000 },
    { slug: "tv-printhub", vendor: "PrintHub", invoice: "TV-PRT-044", date: "08 Dec 2026", amount: 18_000 },
    { slug: "tv-flower-house", vendor: "Flower House", invoice: "TV-DEC-229", date: "09 Dec 2026", amount: 12_000 },
    { slug: "tv-cafe-mocha", vendor: "Cafe Mocha", invoice: "TV-CAT-901", date: "10 Dec 2026", amount: 15_500 },
    { slug: "tv-cablecraft", vendor: "CableCraft", invoice: "TV-TEC-588", date: "11 Dec 2026", amount: 22_000 },
    { slug: "tv-eventkart", vendor: "EventKart Supplies", invoice: "TV-MSC-210", date: "12 Dec 2026", amount: 9_500 },
    { slug: "tv-stagerent", vendor: "StageRent India", invoice: "TV-TEC-602", date: "13 Dec 2026", amount: 18_000 },
    { slug: "tv-lens-light", vendor: "Lens & Light Studio", invoice: "TV-MKT-399", date: "14 Dec 2026", amount: 38_000 },
    { slug: "tv-chai-point", vendor: "Chai Point", invoice: "TV-CAT-955", date: "14 Dec 2026", amount: 22_000 },
    { slug: "tv-visionrent", vendor: "VisionRent LED", invoice: "TV-TEC-701", date: "15 Dec 2026", amount: 64_000 },
    { slug: "tv-awardcraft", vendor: "AwardCraft Trophies", invoice: "TV-MSC-233", date: "15 Dec 2026", amount: 18_500 },
    { slug: "tv-citycabs", vendor: "CityCabs", invoice: "TV-TRN-140", date: "13 Dec 2026", amount: 12_500 },
    { slug: "tv-balloon-bar", vendor: "Balloon Bar", invoice: "TV-DEC-252", date: "12 Dec 2026", amount: 8_000 },
    { slug: "tv-campus-bites", vendor: "Campus Bites", invoice: "TV-CAT-777", date: "14 Dec 2026", amount: 25_000 },
    { slug: "tv-campus-bites-variant", vendor: "Campus Bites", invoice: "TV-CAT-781", date: "14 Dec 2026", amount: 25_000, variant: true },
  ];

  for (const receipt of receiptsToBuild) {
    receiptArtifacts.set(receipt.slug, await buildReceipt(receipt));
  }

  const expenseRows: Array<{
    reference: string;
    eventId: string;
    category: string;
    vendor: string;
    description: string;
    amount: number;
    tax?: number;
    status: "PENDING" | "UNDER_REVIEW" | "VERIFIED" | "FLAGGED" | "REJECTED";
    date: string;
    invoice: string | null;
    submittedBy: string;
    receiptSlug?: string;
    reviewNotes?: string;
    reviewedBy?: string;
    submittedAt?: string;
  }> = [
    { reference: "EXP-TV-1001", eventId: technoverve.id, category: "Decoration", vendor: "Shree Ganesh Decorators", description: "Stage backdrop, entrance arch and signage", amount: 120_000, tax: 18_000, status: "VERIFIED", date: "2026-12-02", invoice: "TV-DEC-221", submittedBy: "priya", receiptSlug: "tv-shree-ganesh", reviewedBy: "admin" },
    { reference: "EXP-TV-1002", eventId: technoverve.id, category: "Food & Hospitality", vendor: "Annapurna Caterers", description: "Day 1 lunch and refreshments for 420 participants", amount: 150_000, tax: 12_000, status: "VERIFIED", date: "2026-12-05", invoice: "TV-CAT-889", submittedBy: "rohan", receiptSlug: "tv-annapurna", reviewedBy: "admin" },
    { reference: "EXP-TV-1003", eventId: technoverve.id, category: "Marketing", vendor: "PixelWorks Media", description: "Social media campaign creatives and print collateral", amount: 45_000, tax: 6_800, status: "VERIFIED", date: "2026-12-03", invoice: "TV-MKT-341", submittedBy: "ananya", receiptSlug: "tv-pixelworks", reviewedBy: "admin" },
    { reference: "EXP-TV-1004", eventId: technoverve.id, category: "Technical", vendor: "SoundLab Events", description: "Line array sound system and mixing console rental", amount: 110_000, tax: 16_500, status: "VERIFIED", date: "2026-12-04", invoice: "TV-TEC-552", submittedBy: "karan", receiptSlug: "tv-soundlab", reviewedBy: "admin" },
    { reference: "EXP-TV-1005", eventId: technoverve.id, category: "Transportation", vendor: "Sharma Travels", description: "Participant shuttles between campus and railway station", amount: 40_000, tax: 3_600, status: "VERIFIED", date: "2026-12-06", invoice: "TV-TRN-118", submittedBy: "meera", receiptSlug: "tv-sharma-travels", reviewedBy: "admin" },
    { reference: "EXP-TV-1006", eventId: technoverve.id, category: "Accommodation", vendor: "Hotel Blue Orchid", description: "Guest speaker accommodation for two nights", amount: 55_000, tax: 5_000, status: "VERIFIED", date: "2026-12-07", invoice: "TV-HTL-903", submittedBy: "priya", receiptSlug: "tv-blue-orchid", reviewedBy: "admin" },
    { reference: "EXP-TV-1007", eventId: technoverve.id, category: "Miscellaneous", vendor: "PrintHub", description: "ID cards, lanyards and direction boards", amount: 18_000, tax: 2_700, status: "VERIFIED", date: "2026-12-08", invoice: "TV-PRT-044", submittedBy: "rohan", receiptSlug: "tv-printhub", reviewedBy: "admin" },
    { reference: "EXP-TV-1008", eventId: technoverve.id, category: "Decoration", vendor: "Flower House", description: "Fresh floral arrangements for the main stage", amount: 12_000, status: "VERIFIED", date: "2026-12-09", invoice: "TV-DEC-229", submittedBy: "ananya", receiptSlug: "tv-flower-house", reviewedBy: "admin" },
    { reference: "EXP-TV-1009", eventId: technoverve.id, category: "Food & Hospitality", vendor: "Cafe Mocha", description: "Volunteer meals during setup day", amount: 15_500, status: "VERIFIED", date: "2026-12-10", invoice: "TV-CAT-901", submittedBy: "meera", receiptSlug: "tv-cafe-mocha", reviewedBy: "admin" },
    { reference: "EXP-TV-1010", eventId: technoverve.id, category: "Technical", vendor: "CableCraft", description: "Stage cabling, connectors and power distribution", amount: 22_000, tax: 3_300, status: "VERIFIED", date: "2026-12-11", invoice: "TV-TEC-588", submittedBy: "karan", receiptSlug: "tv-cablecraft", reviewedBy: "admin" },
    { reference: "EXP-TV-1011", eventId: technoverve.id, category: "Miscellaneous", vendor: "EventKart Supplies", description: "Registration desk stationery and badges", amount: 9_500, status: "VERIFIED", date: "2026-12-12", invoice: "TV-MSC-210", submittedBy: "priya", receiptSlug: "tv-eventkart", reviewedBy: "admin" },
    { reference: "EXP-TV-1012", eventId: technoverve.id, category: "Technical", vendor: "StageRent India", description: "Modular stage risers for robotics arena", amount: 18_000, tax: 2_700, status: "VERIFIED", date: "2026-12-13", invoice: "TV-TEC-602", submittedBy: "rohan", receiptSlug: "tv-stagerent", reviewedBy: "admin" },
    { reference: "EXP-TV-1013", eventId: technoverve.id, category: "Marketing", vendor: "Lens & Light Studio", description: "Event photography and highlight film", amount: 38_000, tax: 4_200, status: "PENDING", date: "2026-12-14", invoice: "TV-MKT-399", submittedBy: "ananya", receiptSlug: "tv-lens-light" },
    { reference: "EXP-TV-1014", eventId: technoverve.id, category: "Food & Hospitality", vendor: "Chai Point", description: "Evening tea and snacks for judges", amount: 22_000, tax: 2_000, status: "PENDING", date: "2026-12-14", invoice: "TV-CAT-955", submittedBy: "meera", receiptSlug: "tv-chai-point" },
    { reference: "EXP-TV-1015", eventId: technoverve.id, category: "Technical", vendor: "VisionRent LED", description: "LED wall rental for the keynote stage", amount: 64_000, tax: 9_600, status: "PENDING", date: "2026-12-15", invoice: "TV-TEC-701", submittedBy: "karan", receiptSlug: "tv-visionrent" },
    { reference: "EXP-TV-1016", eventId: technoverve.id, category: "Miscellaneous", vendor: "AwardCraft Trophies", description: "Trophies and certificates for winners", amount: 18_500, status: "PENDING", date: "2026-12-15", invoice: "TV-MSC-233", submittedBy: "rohan", receiptSlug: "tv-awardcraft" },
    { reference: "EXP-TV-1017", eventId: technoverve.id, category: "Miscellaneous", vendor: "QuickPrint Works", description: "Last-minute banner printing — receipt pending", amount: 14_000, status: "FLAGGED", date: "2026-12-15", invoice: "TV-MSC-241", submittedBy: "ananya", reviewNotes: "Supporting receipt has not been provided." },
    { reference: "EXP-TV-1018", eventId: technoverve.id, category: "Transportation", vendor: "CityCabs", description: "Airport pickup for guest speakers", amount: 12_500, status: "UNDER_REVIEW", date: "2026-12-13", invoice: "TV-TRN-140", submittedBy: "meera", receiptSlug: "tv-citycabs", reviewNotes: "Awaiting trip log from the vendor." },
    { reference: "EXP-TV-1019", eventId: technoverve.id, category: "Decoration", vendor: "Balloon Bar", description: "Balloon arch for the photo booth", amount: 8_000, status: "UNDER_REVIEW", date: "2026-12-12", invoice: "TV-DEC-252", submittedBy: "ananya", receiptSlug: "tv-balloon-bar", reviewNotes: "Vendor quote differs from the invoice by ₹500." },
    { reference: "EXP-TV-1020", eventId: technoverve.id, category: "Food & Hospitality", vendor: "Campus Bites", description: "Late-night snacks for hackathon participants", amount: 25_000, tax: 2_500, status: "FLAGGED", date: "2026-12-14", invoice: "TV-CAT-777", submittedBy: "rohan", receiptSlug: "tv-campus-bites" },
    { reference: "EXP-TV-1021", eventId: technoverve.id, category: "Food & Hospitality", vendor: "Campus Bites", description: "Late-night snacks for hackathon participants", amount: 25_000, tax: 2_500, status: "FLAGGED", date: "2026-12-14", invoice: "TV-CAT-777", submittedBy: "ananya", receiptSlug: "tv-campus-bites" },
    { reference: "EXP-TV-1022", eventId: technoverve.id, category: "Food & Hospitality", vendor: "Campus Bites", description: "Late-night snacks for hackathon participants", amount: 25_000, tax: 2_500, status: "FLAGGED", date: "2026-12-14", invoice: "TV-CAT-781", submittedBy: "meera", receiptSlug: "tv-campus-bites-variant" },
    { reference: "EXP-TV-1023", eventId: technoverve.id, category: "Marketing", vendor: "AdVantage Hoardings", description: "City hoarding campaign — vendor not empanelled", amount: 80_000, status: "REJECTED", date: "2026-12-11", invoice: "TV-MKT-410", submittedBy: "karan", reviewNotes: "Vendor is not on the approved list and the quote was never reviewed." },
    { reference: "EXP-AR-2001", eventId: aarambh.id, category: "Decoration", vendor: "Rangoli Decorators", description: "Advance for stage and entrance decoration", amount: 48_000, tax: 4_000, status: "VERIFIED", date: "2026-12-10", invoice: "AR-DEC-101", submittedBy: "priya", reviewedBy: "admin" },
    { reference: "EXP-AR-2002", eventId: aarambh.id, category: "Food & Hospitality", vendor: "Annapurna Caterers", description: "Catering advance for three festival days", amount: 95_000, tax: 8_000, status: "VERIFIED", date: "2026-12-11", invoice: "AR-CAT-204", submittedBy: "meera", reviewedBy: "admin" },
    { reference: "EXP-AR-2003", eventId: aarambh.id, category: "Marketing", vendor: "Campus Media", description: "Poster and social media campaign", amount: 22_000, status: "VERIFIED", date: "2026-12-09", invoice: "AR-MKT-77", submittedBy: "priya", reviewedBy: "admin" },
    { reference: "EXP-AR-2004", eventId: aarambh.id, category: "Technical", vendor: "SoundLab Events", description: "Sound and lighting advance", amount: 35_000, tax: 5_200, status: "VERIFIED", date: "2026-12-12", invoice: "AR-TEC-311", submittedBy: "meera", reviewedBy: "admin" },
    { reference: "EXP-AR-2005", eventId: aarambh.id, category: "Transportation", vendor: "Sharma Travels", description: "Participant transport booking advance", amount: 28_000, status: "PENDING", date: "2026-12-13", invoice: "AR-TRN-88", submittedBy: "priya" },
    { reference: "EXP-AR-2006", eventId: aarambh.id, category: "Decoration", vendor: "Bloom & Co", description: "Floral stage decoration balance", amount: 12_000, status: "PENDING", date: "2026-12-14", invoice: "AR-DEC-115", submittedBy: "meera" },
  ];

  console.log("Seeding expenses…");
  for (const row of expenseRows) {
    const expense = await prisma.expense.create({
      data: {
        reference: row.reference,
        eventId: row.eventId,
        categoryId: allocationId(row.eventId === technoverve.id ? technoverve : aarambh, row.category),
        vendorName: row.vendor,
        description: row.description,
        amountPaise: rs(row.amount),
        taxPaise: rs(row.tax ?? 0),
        transactionDate: d(row.date),
        invoiceNumber: row.invoice,
        status: row.status,
        submittedById: users[row.submittedBy].id,
        submittedAt: d(row.submittedAt ?? row.date),
        reviewedById: row.reviewedBy ? users[row.reviewedBy].id : null,
        reviewedAt: row.reviewedBy ? new Date(d(row.date).getTime() + 18 * 60 * 60 * 1000) : null,
        reviewNotes: row.reviewNotes ?? null,
      },
    });

    if (row.receiptSlug) {
      const artifact = receiptArtifacts.get(row.receiptSlug);
      if (!artifact) throw new Error(`Missing receipt artifact ${row.receiptSlug}`);
      await prisma.receipt.create({
        data: {
          expenseId: expense.id,
          storageProvider: artifact.storageProvider,
          storageKey: artifact.storageKey,
          fileName: artifact.fileName,
          mimeType: "image/jpeg",
          sizeBytes: artifact.sizeBytes,
          sha256: artifact.sha256,
          phash: artifact.phash,
          ocrStatus: "SKIPPED",
          ocrError: "Seeded demo receipt — OCR is not run during seeding.",
          uploadedById: users[row.submittedBy].id,
        },
      });
    }

    if (row.status === "VERIFIED") {
      const ledgerEntry = await prisma.ledgerEntry.create({
        data: {
          eventId: row.eventId,
          transactionType: "EXPENSE",
          referenceId: expense.id,
          amountPaise: -expense.amountPaise,
          description: `Approved expense ${expense.reference} — ${expense.vendorName} (${row.category})`,
          createdById: users.admin.id,
          createdAt: new Date(d(row.date).getTime() + 18 * 60 * 60 * 1000),
          metadata: { reference: expense.reference, invoiceNumber: row.invoice, category: row.category },
        },
      });
      void ledgerEntry;
      await prisma.auditLog.create({
        data: {
          actorId: users.admin.id,
          eventId: row.eventId,
          action: "EXPENSE_APPROVE",
          entityType: "Expense",
          entityId: expense.id,
          description: `Expense ${expense.reference} approved for ${formatINR(expense.amountPaise)}.`,
          createdAt: new Date(d(row.date).getTime() + 18 * 60 * 60 * 1000),
        },
      });
    }
  }

  console.log("Seeding correction record…");
  const originalCatering = await prisma.expense.findUniqueOrThrow({
    where: { reference: "EXP-TV-1002" },
  });
  const originalLedger = await prisma.ledgerEntry.findFirstOrThrow({
    where: { eventId: technoverve.id, referenceId: originalCatering.id, transactionType: "EXPENSE" },
  });
  const correction = await prisma.expense.create({
    data: {
      reference: "EXP-TV-1024",
      eventId: technoverve.id,
      categoryId: originalCatering.categoryId,
      vendorName: originalCatering.vendorName,
      description: "Correction of EXP-TV-1002: two dessert trays were cancelled",
      amountPaise: rs(145_000),
      taxPaise: originalCatering.taxPaise,
      transactionDate: originalCatering.transactionDate,
      invoiceNumber: originalCatering.invoiceNumber,
      status: "VERIFIED",
      submittedById: originalCatering.submittedById,
      reviewedById: users.admin.id,
      reviewedAt: new Date(d("2026-12-12").getTime() + 10 * 60 * 60 * 1000),
      reviewNotes: "Two dessert trays were cancelled after the invoice was raised.",
      isCorrection: true,
      correctionOfId: originalCatering.id,
    },
  });
  await prisma.ledgerEntry.create({
    data: {
      eventId: technoverve.id,
      transactionType: "CORRECTION",
      referenceId: correction.id,
      amountPaise: rs(145_000) - rs(150_000),
      description: "Correction EXP-TV-1002 → ₹1,45,000 (two dessert trays cancelled)",
      createdById: users.admin.id,
      correctionOfId: originalLedger.id,
      createdAt: new Date(d("2026-12-12").getTime() + 10 * 60 * 60 * 1000),
      metadata: { originalExpenseId: originalCatering.id, correctionExpenseId: correction.id, deltaPaise: -5000 },
    },
  });
  await prisma.auditLog.create({
    data: {
      actorId: users.admin.id,
      eventId: technoverve.id,
      action: "EXPENSE_CORRECTED",
      entityType: "Expense",
      entityId: correction.id,
      description: "Correction of EXP-TV-1002 from ₹1,50,000 to ₹1,45,000.",
      createdAt: new Date(d("2026-12-12").getTime() + 10 * 60 * 60 * 1000),
      metadata: { originalExpenseId: originalCatering.id, deltaPaise: -5000 },
    },
  });

  console.log("Seeding historical expenses…");
  const historicalSpecs: Array<{
    event: typeof techsprint;
    entries: Array<{ category: string; vendor: string; amount: number; date: string; invoice: string }>;
  }> = [
    {
      event: techsprint,
      entries: [
        { category: "Decoration", vendor: "Shree Ganesh Decorators", amount: 118_000, date: "2025-02-26", invoice: "TS-DEC-11" },
        { category: "Food & Hospitality", vendor: "Annapurna Caterers", amount: 196_000, date: "2025-03-01", invoice: "TS-CAT-24" },
        { category: "Marketing", vendor: "PixelWorks Media", amount: 92_000, date: "2025-02-27", invoice: "TS-MKT-18" },
        { category: "Technical", vendor: "SoundLab Events", amount: 234_000, date: "2025-02-28", invoice: "TS-TEC-33" },
        { category: "Transportation", vendor: "Sharma Travels", amount: 76_000, date: "2025-03-02", invoice: "TS-TRN-07" },
        { category: "Accommodation", vendor: "Hotel Blue Orchid", amount: 71_000, date: "2025-03-03", invoice: "TS-HTL-45" },
      ],
    },
    {
      event: aarambh2025,
      entries: [
        { category: "Decoration", vendor: "Rangoli Decorators", amount: 108_000, date: "2025-10-08", invoice: "A25-DEC-31" },
        { category: "Food & Hospitality", vendor: "Annapurna Caterers", amount: 224_000, date: "2025-10-10", invoice: "A25-CAT-52" },
        { category: "Marketing", vendor: "Campus Media", amount: 86_000, date: "2025-10-09", invoice: "A25-MKT-12" },
        { category: "Technical", vendor: "StageRent India", amount: 126_000, date: "2025-10-11", invoice: "A25-TEC-09" },
        { category: "Transportation", vendor: "CityCabs", amount: 52_000, date: "2025-10-12", invoice: "A25-TRN-20" },
        { category: "Miscellaneous", vendor: "EventKart Supplies", amount: 34_000, date: "2025-10-13", invoice: "A25-MSC-06" },
      ],
    },
    {
      event: innovatex2025,
      entries: [
        { category: "Food & Hospitality", vendor: "Cafe Mocha", amount: 96_000, date: "2025-02-05", invoice: "IX25-CAT-14" },
        { category: "Marketing", vendor: "SocialSpark", amount: 62_000, date: "2025-02-04", invoice: "IX25-MKT-21" },
        { category: "Technical", vendor: "CableCraft", amount: 171_000, date: "2025-02-06", invoice: "IX25-TEC-08" },
        { category: "Miscellaneous", vendor: "PrintHub", amount: 61_000, date: "2025-02-07", invoice: "IX25-MSC-19" },
      ],
    },
  ];

  for (const spec of historicalSpecs) {
    const eventWithAllocations = await prisma.event.findUniqueOrThrow({
      where: { id: spec.event.id },
      include: { allocations: true },
    });
    for (const entry of spec.entries) {
      const allocation = eventWithAllocations.allocations.find((item) => item.name === entry.category);
      if (!allocation) continue;
      const expense = await prisma.expense.create({
        data: {
          reference: `EXP-${entry.invoice}`,
          eventId: spec.event.id,
          categoryId: allocation.id,
          vendorName: entry.vendor,
          description: `${entry.category} services for ${spec.event.name}`,
          amountPaise: rs(entry.amount),
          taxPaise: 0,
          transactionDate: d(entry.date),
          invoiceNumber: entry.invoice,
          status: "VERIFIED",
          submittedById: users.priya.id,
          submittedAt: d(entry.date),
          reviewedById: users.admin.id,
          reviewedAt: new Date(d(entry.date).getTime() + 20 * 60 * 60 * 1000),
        },
      });
      await prisma.ledgerEntry.create({
        data: {
          eventId: spec.event.id,
          transactionType: "EXPENSE",
          referenceId: expense.id,
          amountPaise: -expense.amountPaise,
          description: `Approved expense ${expense.reference} — ${expense.vendorName}`,
          createdById: users.admin.id,
          createdAt: new Date(d(entry.date).getTime() + 20 * 60 * 60 * 1000),
        },
      });
      const settlement = await prisma.settlement.create({
        data: {
          reference: `SET-${entry.invoice}`,
          eventId: spec.event.id,
          organizerId: users.priya.id,
          expenseId: expense.id,
          approvedAmountPaise: expense.amountPaise,
          status: "PAID",
          requestedAt: new Date(d(entry.date).getTime() + 21 * 60 * 60 * 1000),
          approvedById: users.admin.id,
          approvedAt: new Date(d(entry.date).getTime() + 22 * 60 * 60 * 1000),
          paidById: users.admin.id,
          paidAt: new Date(d(entry.date).getTime() + 30 * 60 * 60 * 1000),
        },
      });
      await prisma.ledgerEntry.create({
        data: {
          eventId: spec.event.id,
          transactionType: "SETTLEMENT",
          referenceId: settlement.id,
          amountPaise: settlement.approvedAmountPaise,
          description: `Reimbursement paid for ${expense.reference} (informational)`,
          createdById: users.admin.id,
          createdAt: new Date(d(entry.date).getTime() + 30 * 60 * 60 * 1000),
          metadata: { informational: true },
        },
      });
    }
  }

  console.log("Seeding settlements for current events…");
  const settlementStatusByReference: Record<string, "PENDING" | "APPROVED" | "PAID"> = {
    "EXP-TV-1001": "PAID",
    "EXP-TV-1002": "PAID",
    "EXP-TV-1003": "PENDING",
    "EXP-TV-1004": "APPROVED",
    "EXP-TV-1005": "PAID",
    "EXP-TV-1006": "PENDING",
    "EXP-TV-1007": "PAID",
    "EXP-TV-1008": "PENDING",
    "EXP-TV-1009": "APPROVED",
    "EXP-TV-1010": "PENDING",
    "EXP-TV-1011": "PAID",
    "EXP-TV-1012": "PENDING",
    "EXP-AR-2001": "PENDING",
    "EXP-AR-2002": "APPROVED",
    "EXP-AR-2003": "PENDING",
    "EXP-AR-2004": "PENDING",
  };

  const verifiedCurrent = await prisma.expense.findMany({
    where: {
      status: "VERIFIED",
      isCorrection: false,
      eventId: { in: [technoverve.id, aarambh.id] },
    },
    include: { settlement: true },
  });

  for (const expense of verifiedCurrent) {
    const status = settlementStatusByReference[expense.reference];
    if (!status) continue;
    const amount =
      expense.reference === "EXP-TV-1002" ? rs(145_000) : expense.amountPaise;
    const settlement = await prisma.settlement.create({
      data: {
        reference: `SET-${expense.reference}`,
        eventId: expense.eventId,
        organizerId: expense.submittedById,
        expenseId: expense.id,
        approvedAmountPaise: amount,
        status,
        requestedAt: expense.reviewedAt ?? expense.submittedAt,
        approvedById: status === "PENDING" ? null : users.admin.id,
        approvedAt: status === "PENDING" ? null : new Date((expense.reviewedAt ?? expense.submittedAt).getTime() + 60 * 60 * 1000),
        paidById: status === "PAID" ? users.admin.id : null,
        paidAt: status === "PAID" ? new Date((expense.reviewedAt ?? expense.submittedAt).getTime() + 4 * 60 * 60 * 1000) : null,
      },
    });
    if (status === "PAID") {
      await prisma.ledgerEntry.create({
        data: {
          eventId: expense.eventId,
          transactionType: "SETTLEMENT",
          referenceId: settlement.id,
          amountPaise: settlement.approvedAmountPaise,
          description: `Reimbursement paid for ${expense.reference} (informational)`,
          createdById: users.admin.id,
          createdAt: settlement.paidAt ?? new Date(),
          metadata: { informational: true },
        },
      });
      await prisma.auditLog.create({
        data: {
          actorId: users.admin.id,
          eventId: expense.eventId,
          action: "SETTLEMENT_PAY",
          entityType: "Settlement",
          entityId: settlement.id,
          description: `Settlement ${settlement.reference} marked as paid.`,
          createdAt: settlement.paidAt ?? new Date(),
        },
      });
    }
  }

  console.log("Running integrity engine over seeded claims…");
  const allTechnoExpenses = await prisma.expense.findMany({
    where: { eventId: technoverve.id },
    include: { receipts: true, submittedBy: { select: { name: true } } },
  });
  const technoAllocations = technoverve.allocations;

  for (const expense of allTechnoExpenses) {
    if (expense.isCorrection) continue;
    const history: HistoryExpense[] = allTechnoExpenses
      .filter((item) => !item.isCorrection)
      .map((item) => ({
        id: item.id,
        reference: item.reference,
        vendorName: item.vendorName,
        amountPaise: item.amountPaise,
        transactionDate: item.transactionDate,
        invoiceNumber: item.invoiceNumber,
        status: item.status,
        submittedAt: item.submittedAt,
        submittedById: item.submittedById,
        submittedByName: item.submittedBy.name,
        isCorrection: false,
        receipts: item.receipts.map((receipt) => ({ sha256: receipt.sha256, phash: receipt.phash })),
      }));

    const categorySpend = computeCategorySpend(
      technoAllocations.map((allocation) => ({
        id: allocation.id,
        name: allocation.name,
        allocatedPaise: allocation.allocatedPaise,
        plannedPaise: allocation.plannedPaise,
      })),
      allTechnoExpenses
        .filter((item) => item.id !== expense.id && item.categoryId === expense.categoryId)
        .map((item) => ({
          id: item.id,
          categoryId: item.categoryId,
          amountPaise: item.amountPaise,
          status: item.status,
          isCorrection: item.isCorrection,
          correctionOfId: item.correctionOfId,
        })),
    ).get(expense.categoryId);

    const outcome = evaluateIntegrity({
      expense: {
        id: expense.id,
        amountPaise: expense.amountPaise,
        taxPaise: expense.taxPaise,
        transactionDate: expense.transactionDate,
        invoiceNumber: expense.invoiceNumber,
        vendorName: expense.vendorName,
      },
      event: { startDate: technoverve.startDate, endDate: technoverve.endDate },
      category: {
        name: technoAllocations.find((allocation) => allocation.id === expense.categoryId)?.name ?? "Category",
        allocatedPaise: technoAllocations.find((allocation) => allocation.id === expense.categoryId)?.allocatedPaise ?? 0,
        approvedPaise: categorySpend?.approvedPaise ?? 0,
        pendingPaise: categorySpend?.pendingPaise ?? 0,
      },
      currentReceipts: expense.receipts.map((receipt) => ({ sha256: receipt.sha256, phash: receipt.phash })),
      history,
      rules: DEFAULT_RULES,
      today: d("2026-12-15"),
    });

    await prisma.verificationResult.create({
      data: {
        expenseId: expense.id,
        status: outcome.status,
        riskScore: outcome.riskScore,
        triggeredRules: outcome.triggeredRules,
        explanation: outcome.explanation,
        createdAt: new Date(expense.submittedAt.getTime() + 2 * 60 * 1000),
      },
    });

    for (const match of outcome.duplicates) {
      await prisma.duplicateMatch.create({
        data: {
          expenseId: expense.id,
          matchedExpenseId: match.matchedExpenseId,
          level: match.level,
          reason: match.reason,
          score: match.score,
          createdAt: new Date(expense.submittedAt.getTime() + 2 * 60 * 1000),
        },
      });
    }
  }

  console.log("Seeding forecasts…");
  const completedEvents = await prisma.event.findMany({
    where: { status: { in: ["COMPLETED", "ARCHIVED"] } },
    include: { allocations: true, expenses: { where: { status: "VERIFIED" } } },
  });

  const historicalEvents: HistoricalEvent[] = completedEvents.map((event) => {
    const categories = event.allocations.map((allocation) => {
      const spend = computeCategorySpend(
        [{ id: allocation.id, name: allocation.name, allocatedPaise: allocation.allocatedPaise, plannedPaise: allocation.plannedPaise }],
        event.expenses
          .filter((expense) => expense.categoryId === allocation.id)
          .map((expense) => ({
            id: expense.id,
            categoryId: expense.categoryId,
            amountPaise: expense.amountPaise,
            status: "VERIFIED" as const,
            isCorrection: expense.isCorrection,
            correctionOfId: expense.correctionOfId,
          })),
      ).get(allocation.id);
      return {
        name: allocation.name,
        allocatedPaise: allocation.allocatedPaise,
        approvedPaise: spend?.approvedPaise ?? 0,
      };
    });
    return {
      id: event.id,
      name: event.name,
      startDate: event.startDate,
      endDate: event.endDate,
      totalBudgetPaise: event.totalBudgetPaise,
      approvedPaise: categories.reduce((sum, category) => sum + category.approvedPaise, 0),
      categories,
    };
  });

  const ratios = historicalCategoryRatios(historicalEvents);

  for (const event of [technoverve, aarambh]) {
    const eventExpenses = await prisma.expense.findMany({
      where: { eventId: event.id },
      select: {
        id: true,
        categoryId: true,
        amountPaise: true,
        status: true,
        isCorrection: true,
        correctionOfId: true,
      },
    });
    const spendMap = computeCategorySpend(
      event.allocations.map((allocation) => ({
        id: allocation.id,
        name: allocation.name,
        allocatedPaise: allocation.allocatedPaise,
        plannedPaise: allocation.plannedPaise,
      })),
      eventExpenses as ExpenseLike[],
    );
    const expectedByCategory = new Map<string, number>();
    for (const expense of eventExpenses) {
      if (expense.isCorrection || expense.status === "VERIFIED") continue;
      const probability = PENDING_PROBABILITY[expense.status];
      if (probability <= 0) continue;
      expectedByCategory.set(
        expense.categoryId,
        (expectedByCategory.get(expense.categoryId) ?? 0) + Math.round(expense.amountPaise * probability),
      );
    }

    const forecast = forecastBudget({
      totalBudgetPaise: event.totalBudgetPaise,
      startDate: event.startDate,
      endDate: event.endDate,
      asOf: d("2026-12-15"),
      categories: event.allocations.map((allocation) => {
        const spend = spendMap.get(allocation.id);
        const ratio = ratios.get(allocation.name);
        return {
          id: allocation.id,
          name: allocation.name,
          allocatedPaise: allocation.allocatedPaise,
          plannedPaise: allocation.plannedPaise,
          approvedPaise: spend?.approvedPaise ?? 0,
          expectedPendingPaise: expectedByCategory.get(allocation.id) ?? 0,
          historical: ratio ? { averageRatio: ratio.averageRatio, samples: ratio.samples } : undefined,
        };
      }),
    });

    await prisma.budgetForecast.create({
      data: {
        eventId: event.id,
        method: forecast.method,
        predictedFinalPaise: forecast.predictedFinalPaise,
        predictedOverrunPaise: forecast.predictedOverrunPaise,
        confidence: forecast.confidence,
        inputs: {
          progressPercent: forecast.progressPercent,
          approvedPaise: forecast.approvedPaise,
          expectedPendingPaise: forecast.expectedPendingPaise,
          plannedRemainingPaise: forecast.plannedRemainingPaise,
          methodLabel: forecast.methodLabel,
        },
        categoryForecasts: forecast.categoryForecasts.map((category) => ({
          name: category.name,
          predictedPaise: category.predictedPaise,
          allocatedPaise: category.allocatedPaise,
          overrunPaise: category.predictedOverrunPaise,
        })),
        createdById: users.admin.id,
        createdAt: d("2026-12-15"),
      },
    });
  }

  console.log("Seeding reallocation request…");
  const marketingAllocation = technoverve.allocations.find((allocation) => allocation.name === "Marketing")!;
  const foodAllocation = technoverve.allocations.find((allocation) => allocation.name === "Food & Hospitality")!;
  await prisma.reallocationRequest.create({
    data: {
      eventId: technoverve.id,
      fromCategoryId: marketingAllocation.id,
      toCategoryId: foodAllocation.id,
      amountPaise: rs(15_000),
      reason: "Food vendor costs increased after the final participant count; marketing campaign is under-spent.",
      status: "PENDING",
      requestedById: users.priya.id,
    },
  });

  const counts = {
    users: await prisma.user.count(),
    events: await prisma.event.count(),
    expenses: await prisma.expense.count(),
    receipts: await prisma.receipt.count(),
    contributions: await prisma.contribution.count(),
    ledger: await prisma.ledgerEntry.count(),
    settlements: await prisma.settlement.count(),
    verificationResults: await prisma.verificationResult.count(),
    duplicateMatches: await prisma.duplicateMatch.count(),
    forecasts: await prisma.budgetForecast.count(),
  };

  console.log("\nSeed complete:", counts);
  console.log("\nDemo credentials:");
  console.log("  Admin:      admin@verifund.dev / Admin@1234");
  console.log("  Organizer:  priya@verifund.dev / Organizer@1234");
  console.log("  Viewer:     viewer@verifund.dev / Viewer@1234");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
