import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import axios from "axios";

const TIMEOUT_MS = 6000;
const MAX_HTML_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 4;
const MAX_CACHED = 1000;
const CACHE_MS = 24 * 60 * 60 * 1000;
const FAILED_CACHE_MS = 10 * 60 * 1000;

// Customers choose these links, so the server must never open its own network
const PRIVATE_IPV4 = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
]) {
  PRIVATE_IPV4.addSubnet(address, prefix, "ipv4");
}
// Public IPv6 is 2000::/3, except ranges that are reserved or wrap an IPv4 address
const GLOBAL_IPV6 = new net.BlockList();
GLOBAL_IPV6.addSubnet("2000::", 3, "ipv6");
const RESERVED_IPV6 = new net.BlockList();
RESERVED_IPV6.addSubnet("2001::", 23, "ipv6");
RESERVED_IPV6.addSubnet("2001:db8::", 32, "ipv6");
RESERVED_IPV6.addSubnet("2002::", 16, "ipv6");

export function isPublicAddress(address) {
  if (net.isIPv4(address)) return !PRIVATE_IPV4.check(address, "ipv4");
  return (
    net.isIPv6(address) &&
    GLOBAL_IPV6.check(address, "ipv6") &&
    !RESERVED_IPV6.check(address, "ipv6")
  );
}

/** Checks the address actually connected to, so DNS can't change in between. */
function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) {
      return callback(new Error("Address is not public"));
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

const httpAgent = new http.Agent({ lookup: publicLookup });
const httpsAgent = new https.Agent({ lookup: publicLookup });

/** Returns the address as a URL when it is safe to open, else null. */
export function parsePublicUrl(value, base) {
  if (!URL.canParse(value, base)) return null;
  const url = new URL(value, base);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const isAllowed =
    ["http:", "https:"].includes(url.protocol) &&
    !url.port &&
    !url.username &&
    !url.password &&
    // Addresses written as numbers skip the DNS lookup above
    (!net.isIP(host) || isPublicAddress(host));
  return isAllowed ? url : null;
}

async function readHtml(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.data) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= MAX_HTML_BYTES) break; // The tags needed are near the top
  }
  const bytes = Buffer.concat(chunks);
  const charset =
    /charset=["']?([\w-]+)/i.exec(response.headers["content-type"])?.[1] ||
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(
      bytes.toString("latin1", 0, 4096),
    )?.[1];
  try {
    return new TextDecoder(charset || "utf-8").decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

const decodeEntities = (text) =>
  text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (whole, hex, dec, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

const clean = (text, maxLength) =>
  decodeEntities(text || "").replace(/\s+/g, " ").trim().slice(0, maxLength);

const MAX_META_TAGS = 300;
const MAX_TAG_LENGTH = 5000;

/**
 * Collects a page's meta tags and title. It moves forward only, because pages
 * can be built to make one big pattern run for minutes.
 */
function readTags(html) {
  const meta = {};
  let title = "";
  let metaTags = 0;
  const opening = /<(!--|(?:script|style|title|meta)\b)/gi;
  for (let match; (match = opening.exec(html)); ) {
    const name = match[1].toLowerCase();

    if (name === "meta") {
      if (++metaTags > MAX_META_TAGS) break;
      const [tag] = html
        .slice(match.index, match.index + MAX_TAG_LENGTH)
        .match(/^(?:"[^"]*"|'[^']*'|[^"'>])*>/) || [""];
      const attributes = {};
      for (const [, key, double, single, bare] of tag.matchAll(
        /(?<![\w:-])([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g,
      )) {
        attributes[key.toLowerCase()] = double ?? single ?? bare;
      }
      const key = (attributes.property || attributes.name)?.toLowerCase();
      if (key && attributes.content) meta[key] ??= attributes.content;
      opening.lastIndex += Math.max(tag.length - match[0].length, 0);
      continue;
    }

    // Skip what is inside, so text in a script isn't mistaken for a tag
    const closing = name === "!--" ? /-->/g : new RegExp(`</${name}`, "gi");
    closing.lastIndex = opening.lastIndex;
    const end = closing.exec(html);
    if (!end) break;
    if (name === "title") {
      const start = html.indexOf(">", opening.lastIndex) + 1;
      title ||= html.slice(start, Math.max(end.index, start));
    }
    opening.lastIndex = closing.lastIndex;
  }
  return { meta, title };
}

/** Reads what a page says about itself for link previews. */
export function parsePreview(html, pageUrl) {
  const { meta, title: pageTitle } = readTags(html);

  const title = clean(
    meta["og:title"] ||
      meta["twitter:title"] ||
      pageTitle,
    200,
  );
  if (!title) return null;

  const image = clean(
    meta["og:image:secure_url"] ||
      meta["og:image"] ||
      meta["og:image:url"] ||
      meta["twitter:image"],
    2000,
  );
  const imageUrl = image && parsePublicUrl(image, pageUrl);
  // The inbox is served over https, where browsers block plain http pictures
  if (imageUrl) imageUrl.protocol = "https:";

  const width = Number(meta["og:image:width"]);
  return {
    title,
    description: clean(
      meta["og:description"] || meta["twitter:description"] || meta.description,
      300,
    ),
    image: imageUrl ? imageUrl.href : null,
    isLargeImage: width ? width >= 300 : meta["twitter:card"] !== "summary",
  };
}

async function loadPreview(link) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = parsePublicUrl(link);
  for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
    const response = await axios.get(url.href, {
      httpAgent,
      httpsAgent,
      signal,
      proxy: false,
      maxRedirects: 0, // Followed here, so that every address is checked
      responseType: "stream",
      validateStatus: () => true,
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en",
        "User-Agent": "Mozilla/5.0 (compatible; LinkPreviewBot/1.0)",
      },
    });
    try {
      const { status, headers } = response;
      if (status >= 300 && status < 400 && headers.location) {
        url = parsePublicUrl(headers.location, url);
        continue;
      }
      if (status !== 200 || !/html/i.test(headers["content-type"])) return null;
      return parsePreview(await readHtml(response), url);
    } finally {
      response.data.destroy();
    }
  }
  return null;
}

const cache = new Map();

/** Preview of a web page, or null when it has none or can't be opened. */
export function getLinkPreview(link) {
  const cached = cache.get(link);
  if (cached && cached.expiresAt > Date.now()) return cached.preview;

  const entry = { expiresAt: Date.now() + CACHE_MS };
  entry.preview = loadPreview(link).catch(() => {
    entry.expiresAt = Date.now() + FAILED_CACHE_MS;
    return null;
  });
  cache.delete(link);
  cache.set(link, entry);
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
  return entry.preview;
}
