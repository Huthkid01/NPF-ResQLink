import { PrismaClient, type IncidentStatus, type UnitType } from "@prisma/client";
import { PERMISSIONS, ROLE_KEYS, ROLE_LABELS, ROLE_PERMISSIONS, passwordSchema } from "@resqlink/shared";
import { getConfig } from "../src/config.js";
import { hashPassword } from "../src/lib/password.js";

const prisma = new PrismaClient();

const ROLE_COPY: Record<(typeof ROLE_KEYS)[number], { description: string; scope: string }> = {
  platform_admin: { description: "Operates the SaaS platform across tenants.", scope: "platform" },
  tenant_admin: { description: "Administers one tenant and its commands.", scope: "tenant" },
  command_admin: { description: "Administers one police command area.", scope: "tenant" },
  station_admin: { description: "Administers one police station.", scope: "tenant" },
  dispatcher: { description: "Coordinates incidents and assigns response units.", scope: "tenant" },
  officer: { description: "Responds to incidents assigned to their unit.", scope: "tenant" },
  auditor: { description: "Reads incidents, users, stations, and audit records.", scope: "tenant" },
  citizen: { description: "Submits emergency reports and tracks their own cases.", scope: "public" },
};

async function setPoint(table: "police_stations" | "response_units" | "incidents", id: string, latitude: number, longitude: number) {
  if (table === "police_stations") {
    await prisma.$executeRaw`UPDATE police_stations SET geom = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography WHERE id = ${id}::uuid`;
  } else if (table === "response_units") {
    await prisma.$executeRaw`UPDATE response_units SET geom = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography WHERE id = ${id}::uuid`;
  } else {
    await prisma.$executeRaw`UPDATE incidents SET geom = ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography WHERE id = ${id}::uuid`;
  }
}

async function main() {
  const config = getConfig();
  if (config.nodeEnv === "production") {
    throw new Error("Refusing to seed demo data when NODE_ENV=production.");
  }
  const password = passwordSchema.parse(process.env.SEED_PASSWORD);
  const passwordHash = await hashPassword(password);

  for (const key of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key },
      update: { description: key },
      create: { key, description: key },
    });
  }
  for (const key of ROLE_KEYS) {
    await prisma.role.upsert({
      where: { key },
      update: { name: ROLE_LABELS[key], description: ROLE_COPY[key].description, scope: ROLE_COPY[key].scope },
      create: { key, name: ROLE_LABELS[key], description: ROLE_COPY[key].description, scope: ROLE_COPY[key].scope },
    });
  }
  await prisma.rolePermission.deleteMany();
  await prisma.rolePermission.createMany({
    data: ROLE_KEYS.flatMap((roleKey) =>
      ROLE_PERMISSIONS[roleKey].map((permissionKey) => ({ roleKey, permissionKey })),
    ),
  });

  const lagos = await upsertTenant({
    slug: "lagos-simulation",
    name: "Lagos State Command (Simulation)",
    region: "Lagos",
    lat: 6.5244,
    lng: 3.3792,
  });
  const fct = await upsertTenant({
    slug: "fct-simulation",
    name: "FCT Command (Simulation)",
    region: "Federal Capital Territory",
    lat: 9.0765,
    lng: 7.3986,
  });

  const lagosHq = await upsertCommand(lagos.id, null, "Lagos State Command (Simulation)", "LAG-HQ", "state");
  const ikejaArea = await upsertCommand(lagos.id, lagosHq.id, "Ikeja Area (Simulation)", "LAG-IKEJA", "area");
  const islandArea = await upsertCommand(lagos.id, lagosHq.id, "Lagos Island Area (Simulation)", "LAG-ISLAND", "area");
  const mainlandArea = await upsertCommand(lagos.id, lagosHq.id, "Mainland Area (Simulation)", "LAG-MAIN", "area");
  const fctHq = await upsertCommand(fct.id, null, "FCT Command (Simulation)", "FCT-HQ", "state");

  const ikeja = await upsertStation({
    tenantId: lagos.id,
    commandId: ikejaArea.id,
    name: "Ikeja Division (Simulation)",
    code: "IKEJA",
    address: "Ikeja, Lagos — demo division, not a real station",
    phone: "+2348010000001",
    latitude: 6.6018,
    longitude: 3.3515,
  });
  const victoria = await upsertStation({
    tenantId: lagos.id,
    commandId: islandArea.id,
    name: "Victoria Island Division (Simulation)",
    code: "VI",
    address: "Victoria Island, Lagos — demo division, not a real station",
    phone: "+2348010000002",
    latitude: 6.4281,
    longitude: 3.4219,
  });
  await upsertStation({
    tenantId: lagos.id,
    commandId: mainlandArea.id,
    name: "Surulere Division (Simulation)",
    code: "SURULERE",
    address: "Surulere, Lagos — demo division, not a real station",
    phone: "+2348010000003",
    latitude: 6.496,
    longitude: 3.354,
  });
  await upsertStation({
    tenantId: lagos.id,
    commandId: mainlandArea.id,
    name: "Yaba Division (Simulation)",
    code: "YABA",
    address: "Yaba, Lagos — demo division, not a real station",
    phone: "+2348010000004",
    latitude: 6.5095,
    longitude: 3.3711,
  });
  const central = await upsertStation({
    tenantId: fct.id,
    commandId: fctHq.id,
    name: "Central Division (Simulation)",
    code: "CENTRAL",
    address: "Central Area, Abuja — demo division, not a real station",
    phone: "+2348010000005",
    latitude: 9.0765,
    longitude: 7.3986,
  });
  await upsertStation({
    tenantId: fct.id,
    commandId: fctHq.id,
    name: "Gwagwalada Division (Simulation)",
    code: "GWAGWALADA",
    address: "Gwagwalada, FCT — demo division, not a real station",
    phone: "+2348010000006",
    latitude: 8.9508,
    longitude: 7.0767,
  });

  const rrs = await upsertUnit({
    tenantId: lagos.id,
    stationId: ikeja.id,
    callSign: "LGS-RRS-01",
    type: "rapid_response",
    latitude: 6.605,
    longitude: 3.348,
    status: "dispatched",
  });
  await upsertUnit({
    tenantId: lagos.id,
    stationId: ikeja.id,
    callSign: "LGS-PTR-12",
    type: "patrol",
    latitude: 6.598,
    longitude: 3.356,
    status: "available",
  });
  await upsertUnit({
    tenantId: lagos.id,
    stationId: victoria.id,
    callSign: "LGS-PTR-04",
    type: "patrol",
    latitude: 6.43,
    longitude: 3.42,
    status: "available",
  });
  await upsertUnit({
    tenantId: fct.id,
    stationId: central.id,
    callSign: "FCT-RRS-02",
    type: "rapid_response",
    latitude: 9.07,
    longitude: 7.4,
    status: "available",
  });

  await upsertUser({
    email: "platform.admin@resqlink.test",
    fullName: "Platform Administrator",
    roleKey: "platform_admin",
    phone: "+2348090000001",
    passwordHash,
  });
  await upsertUser({
    email: "lagos.admin@resqlink.test",
    fullName: "Lagos Tenant Admin",
    roleKey: "tenant_admin",
    tenantId: lagos.id,
    phone: "+2348090000002",
    passwordHash,
  });
  await upsertUser({
    email: "ikeja.command@resqlink.test",
    fullName: "Ikeja Command Administrator",
    roleKey: "command_admin",
    tenantId: lagos.id,
    commandId: ikejaArea.id,
    phone: "+2348090000007",
    passwordHash,
  });
  await upsertUser({
    email: "lagos.audit@resqlink.test",
    fullName: "Lagos Read-Only Auditor",
    roleKey: "auditor",
    tenantId: lagos.id,
    phone: "+2348090000008",
    passwordHash,
  });
  const dispatcher = await upsertUser({
    email: "ikeja.dispatch@resqlink.test",
    fullName: "Ikeja Dispatcher",
    roleKey: "dispatcher",
    tenantId: lagos.id,
    stationId: ikeja.id,
    phone: "+2348090000003",
    passwordHash,
  });
  const officer = await upsertUser({
    email: "ikeja.officer@resqlink.test",
    fullName: "Ikeja Patrol Officer",
    roleKey: "officer",
    tenantId: lagos.id,
    stationId: ikeja.id,
    unitId: rrs.id,
    phone: "+2348090000004",
    passwordHash,
  });
  await upsertUser({
    email: "fct.dispatch@resqlink.test",
    fullName: "FCT Dispatcher",
    roleKey: "dispatcher",
    tenantId: fct.id,
    stationId: central.id,
    phone: "+2348090000005",
    passwordHash,
  });
  const citizen = await upsertUser({
    email: "citizen@resqlink.test",
    fullName: "Amina Okonkwo",
    roleKey: "citizen",
    phone: "+2348030000006",
    passwordHash,
  });

  await restoreDemoIncident({
    reference: "RQ-SEED01",
    tenantId: lagos.id,
    commandId: ikejaArea.id,
    stationId: ikeja.id,
    reporterUserId: citizen.id,
    category: "crime",
    severity: "critical",
    status: "reported",
    title: "Crime in progress",
    description: "Seeded simulation report near Ikeja. No real police unit is involved.",
    phone: "+2348030000006",
    latitude: 6.5965,
    longitude: 3.3555,
  });

  const dispatched = await restoreDemoIncident({
    reference: "RQ-SEED02",
    tenantId: lagos.id,
    commandId: ikejaArea.id,
    stationId: ikeja.id,
    reporterUserId: citizen.id,
    category: "accident",
    severity: "high",
    status: "dispatched",
    title: "Accident",
    description: "Seeded simulation accident with a demo unit already assigned.",
    phone: "+2348030000006",
    latitude: 6.6088,
    longitude: 3.3462,
    acknowledged: true,
  });

  await prisma.incident.update({ where: { id: dispatched.id }, data: { currentUnitId: rrs.id } });
  await prisma.incidentAssignment.deleteMany({ where: { incidentId: dispatched.id } });
  await prisma.incidentAssignment.create({
    data: {
      tenantId: lagos.id,
      incidentId: dispatched.id,
      unitId: rrs.id,
      officerUserId: officer.id,
      assignedByUserId: dispatcher.id,
      status: "assigned",
      note: "Seeded demo assignment.",
    },
  });

  console.log(`Seeded ${config.appName} simulation data.`);
  console.log("Local demo password comes from SEED_PASSWORD.");
  console.log("Accounts: platform.admin@resqlink.test, lagos.admin@resqlink.test, ikeja.command@resqlink.test, ikeja.dispatch@resqlink.test, ikeja.officer@resqlink.test, lagos.audit@resqlink.test, fct.dispatch@resqlink.test, citizen@resqlink.test");
}

async function upsertTenant(input: { slug: string; name: string; region: string; lat: number; lng: number }) {
  const tenant = await prisma.tenant.upsert({
    where: { slug: input.slug },
    update: { name: input.name, region: input.region, status: "active" },
    create: { slug: input.slug, name: input.name, region: input.region, status: "active" },
  });
  await prisma.tenantSettings.upsert({
    where: { tenantId: tenant.id },
    update: {
      simulationMode: true,
      sosEnabled: true,
      brandingName: input.name,
      mapCenterLat: input.lat,
      mapCenterLng: input.lng,
      escalationMinutes: 5,
    },
    create: {
      tenantId: tenant.id,
      simulationMode: true,
      sosEnabled: true,
      brandingName: input.name,
      mapCenterLat: input.lat,
      mapCenterLng: input.lng,
      escalationMinutes: 5,
    },
  });
  return tenant;
}

async function upsertCommand(
  tenantId: string,
  parentId: string | null,
  name: string,
  code: string,
  type: "state" | "area" | "division",
) {
  return prisma.policeCommand.upsert({
    where: { tenantId_code: { tenantId, code } },
    update: { name, type, parentId },
    create: { tenantId, parentId, name, code, type },
  });
}

async function upsertStation(input: {
  tenantId: string;
  commandId: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  latitude: number;
  longitude: number;
}) {
  const station = await prisma.policeStation.upsert({
    where: { tenantId_code: { tenantId: input.tenantId, code: input.code } },
    update: {
      commandId: input.commandId,
      name: input.name,
      address: input.address,
      phone: input.phone,
      latitude: input.latitude,
      longitude: input.longitude,
      status: "active",
      isSimulated: true,
    },
    create: { ...input, status: "active", isSimulated: true },
  });
  await setPoint("police_stations", station.id, input.latitude, input.longitude);
  return station;
}

async function upsertUnit(input: {
  tenantId: string;
  stationId: string;
  callSign: string;
  type: UnitType;
  latitude: number;
  longitude: number;
  status: "available" | "dispatched";
}) {
  const unit = await prisma.responseUnit.upsert({
    where: { tenantId_callSign: { tenantId: input.tenantId, callSign: input.callSign } },
    update: {
      stationId: input.stationId,
      type: input.type,
      status: input.status,
      latitude: input.latitude,
      longitude: input.longitude,
      isSimulated: true,
      lastLocationAt: new Date(),
    },
    create: {
      tenantId: input.tenantId,
      stationId: input.stationId,
      callSign: input.callSign,
      type: input.type,
      status: input.status,
      latitude: input.latitude,
      longitude: input.longitude,
      isSimulated: true,
      lastLocationAt: new Date(),
    },
  });
  await setPoint("response_units", unit.id, input.latitude, input.longitude);
  return unit;
}

async function upsertUser(input: {
  email: string;
  fullName: string;
  roleKey: string;
  passwordHash: string;
  phone: string;
  tenantId?: string;
  commandId?: string;
  stationId?: string;
  unitId?: string;
}) {
  const user = await prisma.user.upsert({
    where: { email: input.email },
    update: {
      fullName: input.fullName,
      roleKey: input.roleKey,
      passwordHash: input.passwordHash,
      phone: input.phone,
      tenantId: input.tenantId ?? null,
      commandId: input.commandId ?? null,
      stationId: input.stationId ?? null,
      unitId: input.unitId ?? null,
      status: "active",
      deletedAt: null,
    },
    create: {
      email: input.email,
      fullName: input.fullName,
      roleKey: input.roleKey,
      passwordHash: input.passwordHash,
      phone: input.phone,
      tenantId: input.tenantId ?? null,
      commandId: input.commandId ?? null,
      stationId: input.stationId ?? null,
      unitId: input.unitId ?? null,
      status: "active",
    },
  });
  await prisma.userRole.upsert({
    where: { userId_roleKey: { userId: user.id, roleKey: input.roleKey } },
    update: {
      tenantId: input.tenantId ?? null,
      commandId: input.commandId ?? null,
      stationId: input.stationId ?? null,
      deletedAt: null,
    },
    create: {
      userId: user.id,
      roleKey: input.roleKey,
      tenantId: input.tenantId ?? null,
      commandId: input.commandId ?? null,
      stationId: input.stationId ?? null,
    },
  });
  return user;
}

async function restoreDemoIncident(input: {
  reference: string;
  tenantId: string;
  commandId: string;
  stationId: string;
  reporterUserId: string;
  category: "crime" | "accident";
  severity: "critical" | "high";
  status: IncidentStatus;
  title: string;
  description: string;
  phone: string;
  latitude: number;
  longitude: number;
  acknowledged?: boolean;
}) {
  await prisma.incident.deleteMany({ where: { reference: input.reference } });
  const incident = await prisma.incident.create({
    data: {
      tenantId: input.tenantId,
      commandId: input.commandId,
      stationId: input.stationId,
      reporterUserId: input.reporterUserId,
      reference: input.reference,
      category: input.category,
      severity: input.severity,
      status: input.status,
      title: input.title,
      description: input.description,
      reporterPhone: input.phone,
      anonymous: false,
      latitude: input.latitude,
      longitude: input.longitude,
      locationRecordedAt: new Date(),
      lastLatitude: input.latitude,
      lastLongitude: input.longitude,
      lastLocationAt: new Date(),
      isSimulated: true,
      acknowledgedAt: input.acknowledged ? new Date() : null,
      statusHistory: {
        create: {
          tenantId: input.tenantId,
          toStatus: input.status,
          note: "Seeded simulation incident.",
        },
      },
    },
  });
  await setPoint("incidents", incident.id, input.latitude, input.longitude);
  return incident;
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
