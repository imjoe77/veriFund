import { describe, expect, it } from "vitest";

import {
  eventSchema,
  expenseSchema,
  fieldErrors,
  loginSchema,
  passwordSchema,
  registerSchema,
  userCreateSchema,
} from "@/lib/validation";

describe("loginSchema", () => {
  it("normalises email casing and surrounding whitespace", () => {
    const parsed = loginSchema.parse({ email: "  ADMIN@VeriFund.DEV ", password: "secret" });
    expect(parsed.email).toBe("admin@verifund.dev");
  });

  it("rejects an invalid email address", () => {
    const result = loginSchema.safeParse({ email: "not-an-email", password: "secret" });
    expect(result.success).toBe(false);
  });
});

describe("registerSchema", () => {
  const valid = {
    name: "Priya Sharma",
    email: "Priya@Example.com",
    password: "Organizer1",
    confirmPassword: "Organizer1",
    role: "ORGANIZER" as const,
  };

  it("accepts a strong password and lowercases the email", () => {
    const parsed = registerSchema.parse(valid);
    expect(parsed.email).toBe("priya@example.com");
    expect(parsed.role).toBe("ORGANIZER");
  });

  it("rejects a short password", () => {
    const result = registerSchema.safeParse({ ...valid, password: "Ab1", confirmPassword: "Ab1" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrors(result.error).password).toContain("at least 8 characters");
    }
  });

  it("requires both a letter and a number", () => {
    const lettersOnly = registerSchema.safeParse({
      ...valid,
      password: "abcdefgh",
      confirmPassword: "abcdefgh",
    });
    expect(lettersOnly.success).toBe(false);
    if (!lettersOnly.success) {
      expect(fieldErrors(lettersOnly.error).password).toContain("number");
    }

    const numbersOnly = registerSchema.safeParse({
      ...valid,
      password: "12345678",
      confirmPassword: "12345678",
    });
    expect(numbersOnly.success).toBe(false);
    if (!numbersOnly.success) {
      expect(fieldErrors(numbersOnly.error).password).toContain("letter");
    }
  });

  it("rejects mismatched password confirmation", () => {
    const result = registerSchema.safeParse({ ...valid, confirmPassword: "Different1" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrors(result.error).confirmPassword).toBe("Passwords do not match");
    }
  });

  it("does not allow self-registration as an administrator", () => {
    const result = registerSchema.safeParse({ ...valid, role: "ADMIN" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrors(result.error).role).toBeDefined();
    }
  });

  it("defaults to the least privileged role", () => {
    const parsed = registerSchema.parse({
      name: "New Viewer",
      email: "viewer2@example.com",
      password: "Viewer123",
      confirmPassword: "Viewer123",
    });
    expect(parsed.role).toBe("VIEWER");
  });
});

describe("eventSchema", () => {
  const valid = {
    name: "TechnoVerve 2026",
    description: "Annual technical festival with competitions and workshops.",
    location: "Pune",
    startDate: "2026-12-14",
    endDate: "2026-12-18",
    totalBudget: "10,00,000.50",
    status: "ACTIVE" as const,
  };

  it("parses rupee input into integer paise", () => {
    const parsed = eventSchema.parse(valid);
    expect(parsed.totalBudget).toBe(100_000_050);
    expect(parsed.startDate.toISOString()).toBe("2026-12-13T18:30:00.000Z");
  });

  it("rejects an end date before the start date", () => {
    const result = eventSchema.safeParse({ ...valid, endDate: "2026-12-01" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrors(result.error).endDate).toContain("on or after");
    }
  });

  it("rejects negative and non-numeric budgets", () => {
    for (const totalBudget of ["-5000", "abc", "10.999"]) {
      const result = eventSchema.safeParse({ ...valid, totalBudget });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(fieldErrors(result.error).totalBudget).toBeDefined();
      }
    }
  });

  it("rejects an over-precise amount and values above the maximum", () => {
    const tooLarge = eventSchema.safeParse({ ...valid, totalBudget: "99999999999" });
    expect(tooLarge.success).toBe(false);
    if (!tooLarge.success) {
      expect(fieldErrors(tooLarge.error).totalBudget).toContain("maximum");
    }
  });
});

describe("expenseSchema", () => {
  const valid = {
    eventId: "event_1",
    categoryId: "category_1",
    vendorName: "Soundwave AV",
    description: "Stage lighting and sound rental",
    amount: "25,000",
    taxAmount: "4,500",
    transactionDate: "2026-12-15",
  };

  it("converts amount and tax to paise", () => {
    const parsed = expenseSchema.parse(valid);
    expect(parsed.amount).toBe(2_500_000);
    expect(parsed.taxAmount).toBe(450_000);
  });

  it("rejects tax greater than the total amount", () => {
    const result = expenseSchema.safeParse({ ...valid, taxAmount: "26000" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrors(result.error).taxAmount).toBe("Tax cannot exceed the total amount");
    }
  });

  it("treats a blank tax amount as zero", () => {
    const parsed = expenseSchema.parse({ ...valid, taxAmount: "" });
    expect(parsed.taxAmount).toBe(0);
  });

  it("requires a category and a meaningful description", () => {
    const result = expenseSchema.safeParse({ ...valid, categoryId: "", description: "Hi" });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrors(result.error);
      expect(errors.categoryId).toBeDefined();
      expect(errors.description).toBeDefined();
    }
  });

  it("rejects negative expense amounts", () => {
    const result = expenseSchema.safeParse({ ...valid, amount: "-100" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrors(result.error).amount).toContain("positive amount");
    }
  });
});

describe("passwordSchema", () => {
  it("rejects a mismatched new password confirmation", () => {
    const result = passwordSchema.safeParse({
      currentPassword: "OldPass1",
      newPassword: "NewPass1",
      confirmPassword: "NewPass2",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrors(result.error).confirmPassword).toBe("Passwords do not match");
    }
  });

  it("rejects a weak new password", () => {
    const result = passwordSchema.safeParse({
      currentPassword: "OldPass1",
      newPassword: "password",
      confirmPassword: "password",
    });
    expect(result.success).toBe(false);
  });
});

describe("userCreateSchema", () => {
  it("allows an administrator to create any role", () => {
    const parsed = userCreateSchema.parse({
      name: "New Admin",
      email: "New.Admin@Example.com",
      password: "AdminPass1",
      role: "ADMIN",
    });
    expect(parsed.email).toBe("new.admin@example.com");
    expect(parsed.role).toBe("ADMIN");
  });
});
