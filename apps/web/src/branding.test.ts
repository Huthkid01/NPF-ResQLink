import { describe, expect, it } from "vitest";
import { BRAND, brandingDisclaimer, brandingMode } from "./branding";

describe("NPF ResQLink branding", () => {
  it("uses the official name and local logo files", () => {
    expect(BRAND.name).toBe("NPF ResQLink");
    expect(BRAND.logo).toBe("/assets/npf-logo.png");
    expect(BRAND.emblem).toBe("/assets/npf-emblem.png");
    expect(BRAND.colors.navy).toBe("#0D1857");
  });

  it("does not claim Force endorsement in the default mode", () => {
    expect(brandingMode()).toBe("demo");
    expect(brandingDisclaimer()).toContain("Not an official Nigeria Police Force system");
  });
});