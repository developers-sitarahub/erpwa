/** A web link, without the punctuation that ends the sentence around it. */
export const LINK_PATTERN = String.raw`(?:https?:\/\/|\bwww\.)[^\s<>]*[^\s<>.,;:!?'"()\[\]{}*_~]\/?`;

const FIRST_LINK = new RegExp(LINK_PATTERN, "i");

export const toHref = (link: string) =>
  /^https?:\/\//i.test(link) ? link : `https://${link}`;

/** The link WhatsApp would preview: the first one in the message. */
export function getFirstLink(text: string) {
  const link = text.match(FIRST_LINK)?.[0];
  return link && URL.canParse(toHref(link)) ? toHref(link) : null;
}

export interface SharedLocation {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  url: string;
}

/** Reads a location message, which the server saves as text ending in a map link. */
export function parseLocation(text: string): SharedLocation | null {
  const match = text.match(
    /^📍 (.+)\n(?:([\s\S]+)\n)?(https:\/\/maps\.google\.com\/\?q=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?))$/u,
  );
  if (!match) return null;
  const [, name, address = "", url, lat, lng] = match;
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (Math.abs(latitude) > 85 || Math.abs(longitude) > 180) return null;
  return { name, address, latitude, longitude, url };
}
