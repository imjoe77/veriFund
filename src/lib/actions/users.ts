"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { db } from "@/lib/db";
import {
  SESSION_COOKIE,
  hashPassword,
  hashSessionToken,
  requireAdmin,
  requireUser,
  verifyPassword,
} from "@/lib/auth/session";
import { actionFailure, str, validationFailure } from "@/lib/actions/helpers";
import type { ActionResult } from "@/lib/actions/types";
import { passwordSchema, profileSchema, userCreateSchema } from "@/lib/validation";
import { recordAudit } from "@/lib/audit";

export async function createUserAction(formData: FormData): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const parsed = userCreateSchema.safeParse({
      name: formData.get("name"),
      email: formData.get("email"),
      password: formData.get("password"),
      role: formData.get("role"),
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const user = await db.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash: await hashPassword(parsed.data.password),
        role: parsed.data.role,
      },
    });
    await recordAudit(db, {
      actorId: admin.id,
      action: "USER_CREATED",
      entityType: "User",
      entityId: user.id,
      description: `Administrator created ${user.name} (${user.role.toLowerCase()}).`,
    });
    revalidatePath("/users");
    return { ok: true, message: `${user.name} added as ${user.role.toLowerCase()}.` };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function updateUserRoleAction(formData: FormData): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const userId = str(formData, "userId");
    const role = str(formData, "role");
    if (!["ADMIN", "ORGANIZER", "VIEWER"].includes(role)) {
      return { ok: false, message: "Invalid role." };
    }
    if (userId === admin.id) return { ok: false, message: "You cannot change your own role." };

    const user = await db.user.update({
      where: { id: userId },
      data: { role: role as "ADMIN" | "ORGANIZER" | "VIEWER" },
    });
    await recordAudit(db, {
      actorId: admin.id,
      action: "USER_ROLE_CHANGED",
      entityType: "User",
      entityId: user.id,
      description: `${user.name} role changed to ${user.role.toLowerCase()}.`,
    });
    revalidatePath("/users");
    return { ok: true, message: `Role updated for ${user.name}.` };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function toggleUserActiveAction(formData: FormData): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const userId = str(formData, "userId");
    if (userId === admin.id) return { ok: false, message: "You cannot deactivate your own account." };

    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) return { ok: false, message: "User not found." };

    if (user.role === "ADMIN" && user.isActive) {
      const activeAdmins = await db.user.count({ where: { role: "ADMIN", isActive: true } });
      if (activeAdmins <= 1) return { ok: false, message: "At least one active administrator is required." };
    }

    const updated = await db.user.update({
      where: { id: userId },
      data: { isActive: !user.isActive },
    });
    await recordAudit(db, {
      actorId: admin.id,
      action: updated.isActive ? "USER_ACTIVATED" : "USER_DEACTIVATED",
      entityType: "User",
      entityId: user.id,
      description: `${user.name} ${updated.isActive ? "activated" : "deactivated"}.`,
    });
    revalidatePath("/users");
    return {
      ok: true,
      message: `${user.name} ${updated.isActive ? "activated" : "deactivated"}.`,
    };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function updateProfileAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const parsed = profileSchema.safeParse({
      name: formData.get("name"),
      email: formData.get("email"),
    });
    if (!parsed.success) return validationFailure(parsed.error);

    await db.user.update({
      where: { id: principal.id },
      data: { name: parsed.data.name, email: parsed.data.email },
    });
    revalidatePath("/settings");
    return { ok: true, message: "Profile updated." };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function changePasswordAction(formData: FormData): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const parsed = passwordSchema.safeParse({
      currentPassword: formData.get("currentPassword"),
      newPassword: formData.get("newPassword"),
      confirmPassword: formData.get("confirmPassword"),
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const user = await db.user.findUniqueOrThrow({ where: { id: principal.id } });
    const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!valid) {
      return {
        ok: false,
        message: "Current password is incorrect.",
        fieldErrors: { currentPassword: "Incorrect password." },
      };
    }
    await db.user.update({
      where: { id: principal.id },
      data: { passwordHash: await hashPassword(parsed.data.newPassword) },
    });
    await db.session.deleteMany({ where: { userId: principal.id } });
    await recordAudit(db, {
      actorId: principal.id,
      action: "PASSWORD_CHANGED",
      entityType: "User",
      entityId: principal.id,
      description: "Password changed. All other sessions were revoked.",
    });
    return { ok: true, message: "Password updated. Please sign in again.", redirectTo: "/login" };
  } catch (error) {
    return actionFailure(error);
  }
}

/** Revoke every session except the one making the request. */
export async function revokeOtherSessionsAction(): Promise<ActionResult> {
  try {
    const principal = await requireUser();
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    if (!token) return { ok: false, message: "Your session could not be identified. Sign in again." };

    const deleted = await db.session.deleteMany({
      where: { userId: principal.id, tokenHash: { not: hashSessionToken(token) } },
    });
    await recordAudit(db, {
      actorId: principal.id,
      action: "SESSIONS_REVOKED",
      entityType: "User",
      entityId: principal.id,
      description: `${deleted.count} other session(s) revoked.`,
      metadata: { revoked: deleted.count },
    });
    revalidatePath("/settings/security");
    return {
      ok: true,
      message: deleted.count === 0 ? "No other sessions were active." : `${deleted.count} other session(s) revoked.`,
    };
  } catch (error) {
    return actionFailure(error);
  }
}
