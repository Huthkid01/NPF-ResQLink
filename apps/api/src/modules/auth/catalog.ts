import { PERMISSIONS, ROLE_KEYS, ROLE_PERMISSIONS } from "@resqlink/shared";
import { prisma } from "../../plugins/prisma.js";

export async function assertPermissionCatalog(): Promise<void> {
  const [roles, permissions, grants] = await Promise.all([
    prisma.role.findMany({ select: { key: true } }),
    prisma.permission.findMany({ select: { key: true } }),
    prisma.rolePermission.findMany({ select: { roleKey: true, permissionKey: true } }),
  ]);

  const roleKeys = new Set(roles.map((role) => role.key));
  const permissionKeys = new Set(permissions.map((permission) => permission.key));
  const actual = new Map<string, Set<string>>();
  for (const grant of grants) {
    const set = actual.get(grant.roleKey) ?? new Set<string>();
    set.add(grant.permissionKey);
    actual.set(grant.roleKey, set);
  }

  const problems: string[] = [];
  for (const role of ROLE_KEYS) {
    if (!roleKeys.has(role)) problems.push(`missing role ${role}`);
    const expected = new Set(ROLE_PERMISSIONS[role]);
    const got = actual.get(role) ?? new Set<string>();
    for (const permission of expected) {
      if (!got.has(permission)) problems.push(`${role} missing ${permission}`);
    }
    for (const permission of got) {
      if (!expected.has(permission as (typeof PERMISSIONS)[number])) {
        problems.push(`${role} has unexpected ${permission}`);
      }
    }
  }
  for (const permission of PERMISSIONS) {
    if (!permissionKeys.has(permission)) problems.push(`missing permission ${permission}`);
  }

  if (problems.length > 0) {
    throw new Error(
      `Role catalog does not match the application. Run npm run db:seed. ${problems.slice(0, 8).join("; ")}`,
    );
  }
}
