import { normalizeNigerianPhone } from "@resqlink/shared";
import { AppError } from "./errors.js";

export function requireNigerianPhone(input: string, path = "phone"): string {
  const phone = normalizeNigerianPhone(input);
  if (!phone) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid Nigerian phone number.", 400, [
      { path, message: "Use a Nigerian mobile number, for example 08012345678." },
    ]);
  }
  return phone;
}
