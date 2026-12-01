"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { guarded, type AdminResult } from "@/server/admin/guard";

// ── Staff ──

export async function setStaffRolesAction(email: string, roleKeys: string[]): Promise<AdminResult> {
  return guarded("staff.manage", async (actorId) => {
    const e = z.string().trim().toLowerCase().email().parse(email);
    const keys = z.array(z.string().max(40)).max(10).parse(roleKeys);
    const user = await db.user.findUnique({ where: { email: e }, include: { roles: { include: { role: true } } } });
    if (!user) return { ok: false, error: "No account with that email. Ask them to register first." };
    if (user.status !== "ACTIVE") return { ok: false, error: "That account isn't active." };
    if (!user.emailVerifiedAt && keys.length) return { ok: false, error: "They need to confirm their email address first (check their inbox), so nobody can pre-register a staff email." };
    const actorIsSuper = (await db.userRole.count({ where: { userId: actorId, role: { key: "super_admin" } } })) > 0;
    const targetIsSuper = user.roles.some((r) => r.role.key === "super_admin");
    // Only a Super Admin can create, change or remove a Super Admin.
    if ((keys.includes("super_admin") || targetIsSuper) && !actorIsSuper) return { ok: false, error: "Only a Super Admin can change Super Admin access." };
    if (targetIsSuper && !keys.includes("super_admin")) {
      const otherSupers = await db.userRole.count({ where: { role: { key: "super_admin" }, NOT: { userId: user.id } } });
      if (!otherSupers) return { ok: false, error: "This is the only Super Admin. Make someone else Super Admin first." };
    }
    const roles = await db.role.findMany({ where: { key: { in: keys } } });
    await db.$transaction([
      db.userRole.deleteMany({ where: { userId: user.id } }),
      ...roles.map((r) => db.userRole.create({ data: { userId: user.id, roleId: r.id } })),
      db.user.update({ where: { id: user.id }, data: { isStaff: roles.length > 0 } }),
      // Force re-login so new permissions apply immediately and removed access is revoked.
      ...(user.id === actorId ? [] : [db.session.deleteMany({ where: { userId: user.id } })]),
    ]);
    await audit({ actorId, action: "staff.roles", entityType: "User", entityId: user.id, data: { email: e, roles: keys } });
    revalidatePath("/admin/staff");
    return { ok: true, message: roles.length ? `${e} now has: ${roles.map((r) => r.name).join(", ")}.` : `Removed staff access for ${e}.` };
  });
}

// ── Two-step sign-in (staff) ──

export async function resetStaffTwoStepAction(userId: string): Promise<AdminResult> {
  return guarded("staff.manage", async (actorId) => {
    const id = z.string().max(40).parse(userId);
    if (id === actorId) return { ok: false, error: "Turn your own two-step sign-in off from My account → Sign-in & security." };
    const actorIsSuper = (await db.userRole.count({ where: { userId: actorId, role: { key: "super_admin" } } })) > 0;
    if (!actorIsSuper) return { ok: false, error: "Only a Super Admin can reset two-step sign-in." };
    const { resetTwoStepFor } = await import("@/server/auth/two-step");
    await resetTwoStepFor(id, actorId);
    revalidatePath("/admin/staff");
    return { ok: true, message: "Two-step sign-in reset. They've been signed out." };
  });
}
