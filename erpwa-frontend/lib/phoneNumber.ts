import { parsePhoneNumberFromString } from "libphonenumber-js/max";

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

interface PhoneInfo {
  /** With "+", unless the number seems to have no country code. */
  text: string;
  /** Two letters, such as "IN". Null when the number doesn't show it. */
  country: string | null;
  countryName: string | null;
}

// Long lists show the same numbers again on every render
const cache = new Map<string, PhoneInfo>();

export function getPhoneInfo(phone: string): PhoneInfo {
  const cached = cache.get(phone);
  if (cached) return cached;

  const digits = phone.replace(/\D/g, "").replace(/^00/, "");
  const parsed = parsePhoneNumberFromString(`+${digits}`);
  const country = (parsed?.isValid() && parsed.country) || null;
  // A 10-digit Indian number saved without 91 would look like another country's
  const isFull = !!country || /^[1-9]\d{10,}$/.test(digits);
  const info = {
    text: isFull ? `+${digits}` : phone,
    country,
    countryName: country && (regionNames.of(country) ?? country),
  };
  cache.set(phone, info);
  return info;
}

export const formatPhone = (phone: string) => getPhoneInfo(phone).text;

/** Whether what the user typed, with or without "+" and spaces, is in a number. */
export function matchesPhone(phone: string | null | undefined, query: string) {
  if (!phone || !/^[\d\s()+-]+$/.test(query)) return false;
  const digits = query.replace(/\D/g, "");
  return !!digits && phone.replace(/\D/g, "").includes(digits);
}
