import { z } from "zod";
import { INCIDENT_CATEGORIES, INCIDENT_STATUSES } from "./incidents.js";
import { ROLE_KEYS } from "./roles.js";

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(128, "Password is too long")
  .regex(/[A-Za-z]/, "Include a letter")
  .regex(/[0-9]/, "Include a number");

export const emailSchema = z
  .string()
  .trim()
  .email("Enter a valid email address")
  .max(254)
  .transform((value) => value.toLowerCase());

export const coordinateSchema = z.object({
  latitude: z.number().gte(-90).lte(90),
  longitude: z.number().gte(-180).lte(180),
  accuracyMeters: z.number().positive().max(50000).optional(),
  recordedAt: z.string().datetime().optional(),
});

export const sosSchema = coordinateSchema.extend({
  category: z.enum(INCIDENT_CATEGORIES),
  description: z.string().trim().max(500).optional().or(z.literal("")),
  phone: z.string().trim().min(7).max(20),
  addressText: z.string().trim().max(200).optional().or(z.literal("")),
  severity: z.enum(["critical", "high", "medium", "low"]).optional(),
  discreet: z.boolean().optional(),
  clientRequestId: z.string().uuid().optional(),
});

export const cancelTrackedSchema = z.object({
  reference: z.string().trim().min(4).max(20),
  reason: z.enum(["false_alarm", "safe_now", "duplicate"]),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: passwordSchema,
  phone: z.string().trim().min(7).max(20),
});

export const statusChangeSchema = z.object({
  status: z.enum(INCIDENT_STATUSES),
  note: z.string().trim().max(280).optional().or(z.literal("")),
});

export const assignUnitSchema = z.object({
  unitId: z.string().uuid(),
});

export const assignStationSchema = z.object({
  stationId: z.string().uuid(),
});

export const incidentNoteSchema = z.object({
  body: z.string().trim().min(1, "Enter a note").max(500),
});

export const CONTRACT_STATUSES = ["trial", "active", "expired", "cancelled"] as const;

export const updateTenantSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  region: z.string().trim().min(2).max(80).optional(),
});

export const tenantFeaturesSchema = z.object({
  simulationMode: z.boolean().optional(),
  sosEnabled: z.boolean().optional(),
  escalationMinutes: z.number().int().min(1).max(120).optional(),
  supportPhone: z.string().trim().max(20).optional().or(z.literal("")),
  brandingName: z.string().trim().max(120).optional().or(z.literal("")),
});

export const tenantContractSchema = z.object({
  contractStatus: z.enum(CONTRACT_STATUSES),
  contractReference: z.string().trim().max(80).optional().or(z.literal("")),
  contractStartsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  contractEndsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  contractNotes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const platformConfigSchema = z.object({
  maintenanceMessage: z.string().trim().max(240),
  supportContact: z.string().trim().max(120),
});

export const createCommandSchema = z.object({
  tenantId: z.string().uuid(),
  name: z.string().trim().min(3).max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,16}$/),
  type: z.enum(["state", "area", "division"]),
  parentId: z.string().uuid().optional().or(z.literal("")),
});

export const createTenantSchema = z.object({
  name: z.string().trim().min(3).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens")
    .min(3)
    .max(40),
  region: z.string().trim().min(2).max(80),
  brandingName: z.string().trim().max(120).optional().or(z.literal("")),
});

export const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: passwordSchema,
  phone: z.string().trim().min(7).max(20).optional().or(z.literal("")),
  role: z.enum(ROLE_KEYS),
  tenantId: z.string().uuid().optional(),
  commandId: z.string().uuid().optional(),
  stationId: z.string().uuid().optional(),
  unitId: z.string().uuid().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  newPassword: passwordSchema,
});

export const createStationSchema = z.object({
  commandId: z.string().uuid(),
  tenantId: z.string().uuid().optional(),
  name: z.string().trim().min(3).max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,16}$/, "Use 2–16 letters, numbers, or hyphens"),
  address: z.string().trim().min(3).max(200),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  latitude: z.number().gte(-90).lte(90),
  longitude: z.number().gte(-180).lte(180),
  jurisdictionRadiusMeters: z.number().int().min(200).max(50_000).optional(),
  routingStrategy: z.enum(["gps_availability", "road_when_configured"]).optional(),
});

export const updateStationSchema = createStationSchema.partial().extend({
  status: z.enum(["active", "inactive"]).optional(),
});

export const createUnitSchema = z.object({
  stationId: z.string().uuid(),
  tenantId: z.string().uuid().optional(),
  callSign: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,20}$/, "Use 2–20 letters, numbers, or hyphens"),
  type: z.enum(["patrol", "rapid_response", "motorcycle", "foot", "ambulance_liaison"]),
  shiftLabel: z.string().trim().max(40).optional().or(z.literal("")),
});

export const unitLocationSchema = coordinateSchema;

export const unitStatusSchema = z.object({
  status: z.enum(["available", "dispatched", "en_route", "on_scene", "busy", "offline", "unavailable"]),
});

export const updateUnitSchema = z.object({
  shiftLabel: z.string().trim().max(40).optional().or(z.literal("")),
  stationId: z.string().uuid().optional(),
});

export const officerAssignmentSchema = z.object({
  role: z.enum(["command_admin", "station_admin", "dispatcher", "officer", "auditor"]).optional(),
  commandId: z.string().uuid().nullable().optional(),
  stationId: z.string().uuid().nullable().optional(),
  unitId: z.string().uuid().nullable().optional(),
});

export const emergencyContactSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(7).max(20),
  relationship: z.string().trim().min(2).max(40),
});

export type SosInput = z.infer<typeof sosSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
