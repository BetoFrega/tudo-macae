const countryCode = "55";

/** Area code and subscriber as published now: a mobile number carries the ninth digit, a landline has none. */
function nationalNumber(digits: string): string | null {
  if (!/^[1-9]{2}\d{8,9}$/u.test(digits)) return null;
  const subscriber = digits.slice(2);
  if (subscriber.length === 9) return subscriber.startsWith("9") ? digits : null;
  // Mobile numbers written before the ninth digit started with 6 to 9; landlines start with 2 to 5.
  if (/^[6-9]/u.test(subscriber)) return `${digits.slice(0, 2)}9${subscriber}`;
  return /^[2-5]/u.test(subscriber) ? digits : null;
}

/** A page's contact in comparable form; pages store it with or without the country code. */
export function publishedWhatsappNumber(value: string): string | null {
  const digits = value.replace(/\D/gu, "");
  return nationalNumber(digits.length > 11 && digits.startsWith(countryCode) ? digits.slice(2) : digits);
}

/**
 * The sender WhatsApp identified, in the same comparable form. It always carries a country code, and only Brazil's
 * is accepted: without that check, a foreign number such as +229 9… reads as area code 22.
 */
export function whatsappSenderNumber(value: string | undefined): string | null {
  return value && /^55\d{10,11}$/u.test(value) ? nationalNumber(value.slice(2)) : null;
}

/** Every way a page may have stored one comparable number. */
export function whatsappNumberSpellings(number: string): string[] {
  const national = number.length === 11 ? [number, `${number.slice(0, 2)}${number.slice(3)}`] : [number];
  return national.flatMap(spelling => [spelling, `${countryCode}${spelling}`]);
}
