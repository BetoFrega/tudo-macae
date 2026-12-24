export const formatPhoneNumber = (value: string) => {
  const numbers = value.replace(/\D/g, "");
  if (numbers.length <= 10) {
    return numbers.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3");
  }
  return numbers.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
};

/** The digits of a typed phone, without the country code. */
export function normalizePhoneInput(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.startsWith("55") && (digits.length === 13 || digits.length === 12)
    ? digits.slice(2)
    : digits;
}
