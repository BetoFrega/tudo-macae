const macaeAreaCode = "22";

/** Reads a typed number the way the registration accepts it: digits with the area code. */
export function phoneAnswer(number: string): { outcome: "valid" | "invalid" } | { outcome: "missing_area_code"; suggestion: string } {
  if (/^\d{10,11}$/u.test(number)) return { outcome: "valid" };
  if (/^\d{8,9}$/u.test(number)) return { outcome: "missing_area_code", suggestion: `${macaeAreaCode}${number}` };
  return { outcome: "invalid" };
}
