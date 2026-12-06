export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "NPF ResQLink API",
    version: "1.0.0",
    description:
      "Versioned REST API for the NPF ResQLink emergency reporting platform. This is a proposed system and does not claim Nigeria Police Force endorsement. Tenant-scoped routes reject another tenant even when the caller knows the resource id. Simulation mode does not contact a live police command.",
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "Auth" },
    { name: "Incidents" },
    { name: "Users" },
    { name: "Stations" },
    { name: "Units" },
    { name: "Tenants" },
    { name: "Audit" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              requestId: { type: "string" },
            },
          },
        },
      },
    },
  },
  paths: {
    "/api/v1/auth/login": {
      post: { tags: ["Auth"], summary: "Sign in and set a rotating refresh cookie", responses: { "200": { description: "Access token" }, "401": { description: "Invalid credentials" }, "429": { description: "Rate limited" } } },
    },
    "/api/v1/auth/logout": {
      post: { tags: ["Auth"], summary: "Revoke the current refresh session", responses: { "200": { description: "Signed out" } } },
    },
    "/api/v1/auth/refresh": {
      post: { tags: ["Auth"], summary: "Rotate the refresh token and issue a new access token", responses: { "200": { description: "New access token" }, "401": { description: "Session rejected" } } },
    },
    "/api/v1/auth/password": {
      post: { tags: ["Auth"], summary: "Change the signed-in user's password and revoke refresh sessions", security: [{ bearerAuth: [] }], responses: { "200": { description: "Password changed" } } },
    },
    "/api/v1/auth/forgot-password": {
      post: { tags: ["Auth"], summary: "Request a password reset. Email delivery is not configured.", responses: { "200": { description: "Accepted without revealing whether the account exists" } } },
    },
    "/api/v1/auth/reset-password": {
      post: { tags: ["Auth"], summary: "Complete a password reset and revoke refresh sessions", responses: { "200": { description: "Password reset" }, "400": { description: "Invalid token" } } },
    },
    "/api/v1/auth/sessions/revoke-all": {
      post: { tags: ["Auth"], summary: "Invalidate every refresh session for the signed-in user", security: [{ bearerAuth: [] }], responses: { "200": { description: "Sessions revoked" } } },
    },
    "/api/v1/incidents": {
      get: { tags: ["Incidents"], summary: "List incidents visible to the caller", security: [{ bearerAuth: [] }], parameters: queryParams(), responses: { "200": { description: "Incident page" }, "403": { description: "Forbidden or wrong tenant" } } },
    },
    "/api/v1/routes/drive": {
      get: { tags: ["Incidents"], summary: "Driving route from a unit to a report GPS point. Staff only.", security: [{ bearerAuth: [] }], responses: { "200": { description: "Road route" }, "503": { description: "Geoapify key is not configured" } } },
    },
    "/api/v1/public/address": {
      get: { tags: ["Stations"], summary: "Nearest street address for a device GPS fix. Does not replace the coordinates.", parameters: [{ name: "latitude", in: "query", required: true, schema: { type: "number" } }, { name: "longitude", in: "query", required: true, schema: { type: "number" } }], responses: { "200": { description: "Address or null" }, "503": { description: "Geoapify key is not configured" } } },
    },
    "/api/v1/public/nearest-station": {
      get: { tags: ["Stations"], summary: "Nearest active station for a citizen location. Returns demo stations while simulation mode is on.", parameters: [{ name: "latitude", in: "query", required: true, schema: { type: "number" } }, { name: "longitude", in: "query", required: true, schema: { type: "number" } }], responses: { "200": { description: "Nearest station or null" }, "400": { description: "Missing coordinates" } } },
    },
    "/api/v1/incidents/sos": {
      post: { tags: ["Incidents"], summary: "Create a simulated emergency report at the nearest station", responses: { "201": { description: "Report accepted" }, "503": { description: "Live integration is not configured" } } },
    },
    "/api/v1/users": {
      get: { tags: ["Users"], summary: "List users in the caller's tenant", security: [{ bearerAuth: [] }], parameters: queryParams(), responses: { "200": { description: "User page" }, "403": { description: "Wrong tenant" } } },
    },
    "/api/v1/users/{id}/activate": {
      post: { tags: ["Users"], summary: "Activate a user in the caller's tenant", security: [{ bearerAuth: [] }], responses: { "200": { description: "Activated" }, "404": { description: "Not in this tenant" } } },
    },
    "/api/v1/users/{id}/deactivate": {
      post: { tags: ["Users"], summary: "Deactivate a user and revoke their sessions", security: [{ bearerAuth: [] }], responses: { "200": { description: "Deactivated" } } },
    },
    "/api/v1/stations": {
      get: { tags: ["Stations"], summary: "List stations in the caller's tenant", security: [{ bearerAuth: [] }], parameters: queryParams(), responses: { "200": { description: "Station page" }, "403": { description: "Wrong tenant" } } },
    },
    "/api/v1/units": {
      get: { tags: ["Units"], summary: "List response units in the caller's tenant", security: [{ bearerAuth: [] }], parameters: queryParams(), responses: { "200": { description: "Unit page" } } },
    },
    "/api/v1/audit": {
      get: { tags: ["Audit"], summary: "List audit records in the caller's tenant", security: [{ bearerAuth: [] }], parameters: queryParams(), responses: { "200": { description: "Audit page" }, "403": { description: "Wrong tenant" } } },
    },
    "/api/v1/analytics/summary": {
      get: { tags: ["Incidents"], summary: "Incident report counts for the caller's tenant", security: [{ bearerAuth: [] }], responses: { "200": { description: "Summary" }, "403": { description: "Wrong tenant" } } },
    },
    "/api/v1/tenants": {
      get: { tags: ["Tenants"], summary: "List tenants. Restricted to the SaaS super admin.", security: [{ bearerAuth: [] }], responses: { "200": { description: "Tenants" }, "403": { description: "Forbidden" } } },
    },
  },
};

function queryParams() {
  return [
    { name: "q", in: "query", schema: { type: "string" } },
    { name: "sort", in: "query", schema: { type: "string" } },
    { name: "order", in: "query", schema: { type: "string", enum: ["asc", "desc"] } },
    { name: "limit", in: "query", schema: { type: "integer" } },
    { name: "offset", in: "query", schema: { type: "integer" } },
    { name: "tenantId", in: "query", schema: { type: "string", format: "uuid" }, description: "Platform administrators may narrow. Other roles are rejected when this is another tenant." },
  ];
}
