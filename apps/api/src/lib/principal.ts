import type { Permission, RoleKey } from "@resqlink/shared";

export type AuthPrincipal = {
  userId: string;
  email: string;
  fullName: string;
  tenantId: string | null;
  tenantName: string | null;
  role: RoleKey;
  roles: RoleKey[];
  commandId: string | null;
  stationId: string | null;
  unitId: string | null;
  permissions: Permission[];
};

export type RequestMeta = {
  ip: string | null;
  userAgent: string | null;
};
