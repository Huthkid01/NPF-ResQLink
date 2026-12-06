export type CommandIntegrationStatus = {
  mode: "simulation" | "authorized";
  connected: false;
  description: string;
};

/**
 * The authorized Nigeria Police command adapter is intentionally unimplemented.
 * Calling it must fail visibly. Simulation reads local demo stations instead.
 */
export function commandIntegrationStatus(simulationMode: boolean): CommandIntegrationStatus {
  if (simulationMode) {
    return {
      mode: "simulation",
      connected: false,
      description:
        "Demo stations and response units stored in this platform. No Nigeria Police command-and-control system is connected.",
    };
  }
  return {
    mode: "authorized",
    connected: false,
    description:
      "Authorized Nigeria Police command integration is not configured. Live emergency reporting is disabled.",
  };
}

export function assertAuthorizedIntegrationAvailable(): never {
  throw new Error("INTEGRATION_NOT_CONFIGURED: Authorized Nigeria Police command integration is not configured.");
}
