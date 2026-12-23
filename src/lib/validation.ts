import { z } from "zod";

import { parseRupeesToPaise } from "@/lib/money";

const rupeeAmount = z
  .string()
  .trim()
  .min(1, "Amount is required")
  .superRefine((value, ctx) => {
    try {
      parseRupeesToPaise(value);
    } catch (error) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: (error as Error).message });
    }
  })
  .transform((value) => parseRupeesToPaise(value));

const optionalRupeeAmount = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : "0"))
  .superRefine((value, ctx) => {
    try {
      parseRupeesToPaise(value);
    } catch (error) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: (error as Error).message });
    }
  })
  .transform((value) => parseRupeesToPaise(value));

const dateInput = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date")
  .transform((value) => new Date(`${value}T00:00:00.000+05:30`));

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your full name").max(80),
    email: z.string().trim().toLowerCase().email("Enter a valid email address"),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .regex(/[A-Za-z]/, "Include at least one letter")
      .regex(/[0-9]/, "Include at least one number"),
    confirmPassword: z.string(),
    role: z.enum(["ORGANIZER", "VIEWER"]).default("VIEWER"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const eventSchema = z
  .object({
    name: z.string().trim().min(3, "Event name is required").max(120),
    description: z.string().trim().min(10, "Add a short description").max(2000),
    location: z.string().trim().min(2, "Location is required").max(160),
    startDate: dateInput,
    endDate: dateInput,
    totalBudget: rupeeAmount,
    status: z.enum(["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"]).default("DRAFT"),
  })
  .refine((data) => data.endDate.getTime() >= data.startDate.getTime(), {
    message: "End date must be on or after the start date",
    path: ["endDate"],
  });

export const eventUpdateSchema = eventSchema;

export const allocationSchema = z.object({
  name: z.string().trim().min(2, "Category name is required").max(60),
  allocated: rupeeAmount,
  planned: optionalRupeeAmount,
  notes: z.string().trim().max(300).optional(),
});

export const allocationsFormSchema = z.object({
  eventId: z.string().min(1),
  allocations: z.array(allocationSchema).min(1, "Add at least one category"),
});

export const contributionSchema = z.object({
  eventId: z.string().min(1),
  contributorName: z.string().trim().min(2, "Contributor is required").max(120),
  contributorEmail: z
    .string()
    .trim()
    .email("Enter a valid email")
    .optional()
    .or(z.literal("")),
  contributorPhone: z.string().trim().max(20).optional(),
  amount: rupeeAmount,
  type: z.enum(["ORGANIZER", "SPONSORSHIP", "INSTITUTIONAL", "DONATION", "OTHER"]),
  description: z.string().trim().max(500).optional(),
  contributedAt: dateInput,
});

export const expenseSchema = z
  .object({
    eventId: z.string().min(1),
    categoryId: z.string().min(1, "Select a category"),
    vendorName: z.string().trim().min(2, "Vendor name is required").max(120),
    description: z.string().trim().min(5, "Describe the expense").max(1000),
    amount: rupeeAmount,
    taxAmount: optionalRupeeAmount,
    transactionDate: dateInput,
    invoiceNumber: z.string().trim().max(60).optional(),
    receiptIds: z.array(z.string()).max(5).optional(),
  })
  .refine((data) => data.taxAmount <= data.amount, {
    message: "Tax cannot exceed the total amount",
    path: ["taxAmount"],
  });

export const expenseEditSchema = expenseSchema;

export const reviewSchema = z.object({
  expenseId: z.string().min(1),
  decision: z.enum(["APPROVE", "REJECT", "REQUEST_CORRECTION"]),
  notes: z.string().trim().max(1000).optional(),
});

export const settlementActionSchema = z.object({
  settlementId: z.string().min(1),
  action: z.enum(["APPROVE", "PAY", "REJECT"]),
  notes: z.string().trim().max(500).optional(),
});

export const correctionSchema = z.object({
  expenseId: z.string().min(1),
  amount: rupeeAmount,
  reason: z.string().trim().min(5, "Explain the correction").max(500),
});

export const reallocationSchema = z.object({
  eventId: z.string().min(1),
  fromCategoryId: z.string().min(1, "Select a source category"),
  toCategoryId: z.string().min(1, "Select a destination category"),
  amount: rupeeAmount,
  reason: z.string().trim().min(5, "Explain the reallocation").max(500),
});

export const memberSchema = z.object({
  eventId: z.string().min(1),
  userId: z.string().min(1),
  role: z.enum(["ORGANIZER", "VIEWER"]),
});

export const ruleSchema = z.object({
  key: z.string().min(1),
  enabled: z.boolean(),
  weight: z.coerce.number().int().min(0).max(100),
  params: z.record(z.string(), z.unknown()).optional(),
});

export const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
});

export const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .regex(/[A-Za-z]/, "Include at least one letter")
      .regex(/[0-9]/, "Include at least one number"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const userCreateSchema = z.object({
  name: z.string().trim().min(2, "Enter a full name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(["ADMIN", "ORGANIZER", "VIEWER"]),
});

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const output: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!output[key]) output[key] = issue.message;
  }
  return output;
}
