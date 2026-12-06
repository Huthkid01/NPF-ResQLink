/**
 * Visible NPF ResQLink identity.
 * Logo files are the assets published on https://www.police.gov.ng/home/
 * (header lockup logo-light34.png and footer crest footer_logo.png).
 * The default mode is a proposed platform and does not claim Force endorsement.
 */
export const BRAND = {
  name: "NPF ResQLink",
  description: "Nigeria Police Force Emergency Alert & Response Coordination System.",
  logo: "/assets/npf-logo.png",
  emblem: "/assets/npf-emblem.png",
  publicSite: "https://www.police.gov.ng/",
  logoSource: "https://www.police.gov.ng/build/frontend/assets/images/logo/logo-light34.png",
  emblemSource: "https://www.police.gov.ng/build/frontend/assets/images/logo/footer_logo.png",
  colors: {
    navy: "#0D1857",
    navyDark: "#060922",
    canvas: "#F1F1F1",
    ink: "#121212",
    muted: "#4D4D4D",
    success: "#217234",
    warning: "#9B6A01",
  },
} as const;

export type BrandingMode = "demo" | "approved";

export function brandingMode(): BrandingMode {
  return import.meta.env.VITE_BRANDING_MODE === "approved" ? "approved" : "demo";
}

export function brandingDisclaimer(): string {
  if (brandingMode() === "approved") return BRAND.description;
  return "Proposed platform. Not an official Nigeria Police Force system, and not authorized to contact live police command.";
}
