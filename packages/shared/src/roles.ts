export const ROLE_KEYS = [
  "platform_admin",
  "tenant_admin",
  "command_admin",
  "station_admin",
  "dispatcher",
  "officer",
  "auditor",
  "citizen",
] as const;

export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLE_LABELS: Record<RoleKey, string> = {
  platform_admin: "SaaS Super Admin",
  tenant_admin: "Tenant Admin",
  command_admin: "Command Administrator",
  station_admin: "Station Administrator",
  dispatcher: "Dispatcher",
  officer: "Police Officer",
  auditor: "Read-Only Auditor",
  citizen: "Citizen",
};

export const PERMISSIONS = [
  "incidents:create",
  "incidents:read",
  "incidents:read_own",
  "incidents:update_status",
  "incidents:cancel_own",
  "incidents:assign",
  "incidents:export",
  "incidents:update_own_location",
  "units:read",
  "units:update_location",
  "units:manage",
  "stations:read",
  "stations:manage",
  "commands:read",
  "users:read",
  "users:manage",
  "tenants:read",
  "tenants:manage",
  "audit:read",
  "analytics:read",
  "notifications:read",
  "contacts:manage_own",
  "system:read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const STAFF_INCIDENT_READ: Permission[] = [
  "incidents:read",
  "incidents:update_status",
  "incidents:assign",
  "incidents:export",
  "units:read",
  "stations:read",
  "commands:read",
  "notifications:read",
  "analytics:read",
];

export const ROLE_PERMISSIONS: Record<RoleKey, readonly Permission[]> = {
  platform_admin: PERMISSIONS,
  tenant_admin: [
    ...STAFF_INCIDENT_READ,
    "units:manage",
    "units:update_location",
    "stations:manage",
    "users:read",
    "users:manage",
    "audit:read",
  ],
  command_admin: [
    ...STAFF_INCIDENT_READ,
    "units:manage",
    "units:update_location",
    "stations:manage",
    "users:read",
    "users:manage",
  ],
  station_admin: [
    ...STAFF_INCIDENT_READ,
    "units:manage",
    "units:update_location",
    "users:read",
    "users:manage",
  ],
  dispatcher: STAFF_INCIDENT_READ,
  officer: [
    "incidents:read",
    "incidents:update_status",
    "units:read",
    "units:update_location",
    "stations:read",
    "notifications:read",
  ],
  auditor: [
    "incidents:read",
    "incidents:export",
    "units:read",
    "stations:read",
    "commands:read",
    "users:read",
    "audit:read",
    "analytics:read",
    "notifications:read",
  ],
  citizen: [
    "incidents:create",
    "incidents:read_own",
    "incidents:cancel_own",
    "incidents:update_own_location",
    "notifications:read",
    "contacts:manage_own",
  ],
};

export function isRoleKey(value: string): value is RoleKey {
  return (ROLE_KEYS as readonly string[]).includes(value);
}

export function permissionsFor(role: RoleKey): Permission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function permissionsForRoles(roles: readonly RoleKey[]): Permission[] {
  const granted = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role]) granted.add(permission);
  }
  return [...granted];
}

export function hasPermission(role: RoleKey, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export const CREATABLE_ROLES: Record<RoleKey, readonly RoleKey[]> = {
  platform_admin: ["tenant_admin", "command_admin", "station_admin", "dispatcher", "officer", "auditor"],
  tenant_admin: ["command_admin", "station_admin", "dispatcher", "officer", "auditor"],
  command_admin: ["station_admin", "dispatcher", "officer"],
  station_admin: ["dispatcher", "officer"],
  dispatcher: [],
  officer: [],
  auditor: [],
  citizen: [],
};

export function canCreateRole(actor: RoleKey, target: RoleKey): boolean {
  return CREATABLE_ROLES[actor].includes(target);
}

export const STATION_SCOPED_ROLES: readonly RoleKey[] = [
  "station_admin",
  "dispatcher",
  "officer",
];
