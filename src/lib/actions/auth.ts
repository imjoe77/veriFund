"use server";

import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { createSession, destroySession, hashPassword, verifyPassword } from "@/lib/auth/session";
import { loginSchema, registerSchema } from "@/lib/validation";
import type { ActionResult } from "@/lib/actions/types";
import { recordAudit } from "@/lib/audit";

const DEMO_ACCOUNTS = {
  admin: { email: "admin@verifund.dev", password: "Admin@1234" },
  organizer: { email: "priya@verifund.dev", password: "Organizer@1234" },
  viewer: { email: "viewer@verifund.dev", password: "Viewer@1234" },
} as const;

export async function loginAction(formData: FormData): Promise<ActionResult> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: "Check your email and password.",
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((issue) => [issue.path.join(".") || "form", issue.message]),
      ),
    };
  }

  const user = await db.user.findUnique({ where: { email: parsed.data.email } });
  if (!user || !user.isActive) {
    return { ok: false, message: "Invalid email or password." };
  }
  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    return { ok: false, message: "Invalid email or password." };
  }

  await createSession(user.id);
  await recordAudit(db, {
    actorId: user.id,
    action: "USER_LOGIN",
    entityType: "User",
    entityId: user.id,
    description: `${user.name} signed in.`,
  });

  return { ok: true, message: `Welcome back, ${user.name.split(" ")[0]}.`, redirectTo: "/dashboard" };
}

export async function demoLoginAction(role: keyof typeof DEMO_ACCOUNTS): Promise<ActionResult> {
  const account = DEMO_ACCOUNTS[role];
  if (!account) return { ok: false, message: "Unknown demo account." };

  const user = await db.user.findUnique({ where: { email: account.email } });
  if (!user) {
    return { ok: false, message: "Demo data has not been seeded yet. Run npm run db:seed." };
  }
  const valid = await verifyPassword(account.password, user.passwordHash);
  if (!valid) return { ok: false, message: "Demo account password mismatch. Re-run the seed script." };

  await createSession(user.id);
  await recordAudit(db, {
    actorId: user.id,
    action: "USER_LOGIN",
    entityType: "User",
    entityId: user.id,
    description: `Demo login as ${user.role.toLowerCase()}.`,
  });
  return { ok: true, message: `Signed in as ${user.name}.`, redirectTo: "/dashboard" };
}

export async function registerAction(formData: FormData): Promise<ActionResult> {
  const parsed = registerSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
    role: formData.get("role") ?? "VIEWER",
  });

  if (!parsed.success) {
    return {
      ok: false,
      message: "Please review the form.",
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((issue) => [issue.path.join(".") || "form", issue.message]),
      ),
    };
  }

  try {
    const user = await db.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash: await hashPassword(parsed.data.password),
        role: parsed.data.role,
      },
    });
    await createSession(user.id);
    await recordAudit(db, {
      actorId: user.id,
      action: "USER_REGISTERED",
      entityType: "User",
      entityId: user.id,
      description: `${user.name} registered as ${user.role.toLowerCase()}.`,
    });
    return {
      ok: true,
      message: "Account created. Welcome to VeriFund.",
      redirectTo: "/dashboard",
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return {
        ok: false,
        message: "An account with this email already exists.",
        fieldErrors: { email: "This email is already registered." },
      };
    }
    throw error;
  }
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}
