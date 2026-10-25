const MAX_HEADER_LENGTH = 300;

function stringHeader(req, name) {
  const raw = req.headers?.[name];
  if (Array.isArray(raw)) return raw[0] ?? null;
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value) return null;
  return value.slice(0, MAX_HEADER_LENGTH);
}

function decodedHeader(req, name) {
  const value = stringHeader(req, name);
  if (!value) return null;
  try {
    return decodeURIComponent(value).slice(0, MAX_HEADER_LENGTH);
  } catch {
    return value;
  }
}

function countryName(code) {
  if (!code) return null;
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function getClientIp(req) {
  const forwarded = stringHeader(req, "x-forwarded-for");
  const candidate =
    forwarded?.split(",")[0]?.trim() ||
    stringHeader(req, "x-real-ip") ||
    req.ip ||
    req.socket?.remoteAddress ||
    null;

  if (!candidate) return null;

  let ip = candidate.trim();
  // Some proxies append a port, and IPv4-mapped IPv6 addresses are noisy.
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) ip = ip.split(":")[0];
  return ip.slice(0, 100);
}

function isPrivateIp(ip) {
  if (!ip) return false;
  return (
    ip === "::1" ||
    ip === "127.0.0.1" ||
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    ip.startsWith("fc") ||
    ip.startsWith("fd") ||
    ip.startsWith("fe80:")
  );
}

export function getRequestLocation(req, ip) {
  const city = decodedHeader(req, "x-vercel-ip-city");
  const region = decodedHeader(req, "x-vercel-ip-country-region");
  const countryCode =
    stringHeader(req, "x-vercel-ip-country") ||
    stringHeader(req, "cf-ipcountry") ||
    null;
  const timezone = decodedHeader(req, "x-vercel-ip-timezone");
  const latitudeHeader = stringHeader(req, "x-vercel-ip-latitude");
  const longitudeHeader = stringHeader(req, "x-vercel-ip-longitude");
  const latitude = latitudeHeader ? Number(latitudeHeader) : null;
  const longitude = longitudeHeader ? Number(longitudeHeader) : null;

  if (city || region || countryCode || timezone) {
    return {
      city,
      region,
      country: countryName(countryCode),
      countryCode,
      timezone,
      latitude: Number.isFinite(latitude) ? latitude : null,
      longitude: Number.isFinite(longitude) ? longitude : null,
      source: "vercel",
    };
  }

  return {
    city: null,
    region: null,
    country: isPrivateIp(ip) ? "Local network" : null,
    countryCode: null,
    timezone: decodedHeader(req, "x-client-timezone"),
    latitude: null,
    longitude: null,
    source: isPrivateIp(ip) ? "local" : "unknown",
  };
}

function matchVersion(ua, regex) {
  const match = regex.exec(ua);
  return match?.[1] ?? null;
}

export function parseUserAgent(userAgent) {
  const ua = typeof userAgent === "string" ? userAgent : "";
  const lower = ua.toLowerCase();

  let browser = "Unknown browser";
  let browserVersion = null;

  if (/edg\//i.test(ua)) {
    browser = "Microsoft Edge";
    browserVersion = matchVersion(ua, /Edg\/([\d.]+)/i);
  } else if (/opr\//i.test(ua) || /opera/i.test(ua)) {
    browser = "Opera";
    browserVersion = matchVersion(ua, /(?:OPR|Opera)\/([\d.]+)/i);
  } else if (/firefox\//i.test(ua) || /fxios/i.test(ua)) {
    browser = "Firefox";
    browserVersion = matchVersion(ua, /(?:Firefox|FxiOS)\/([\d.]+)/i);
  } else if (/samsungbrowser/i.test(ua)) {
    browser = "Samsung Internet";
    browserVersion = matchVersion(ua, /SamsungBrowser\/([\d.]+)/i);
  } else if (/chrome\//i.test(ua) || /crios/i.test(ua)) {
    browser = "Chrome";
    browserVersion = matchVersion(ua, /(?:Chrome|CriOS)\/([\d.]+)/i);
  } else if (/safari\//i.test(ua)) {
    browser = "Safari";
    browserVersion = matchVersion(ua, /Version\/([\d.]+)/i);
  }

  let os = "Unknown OS";
  if (/windows nt 10/i.test(ua)) os = "Windows 10/11";
  else if (/windows nt 6\.3/i.test(ua)) os = "Windows 8.1";
  else if (/windows/i.test(ua)) os = "Windows";
  else if (/iphone|ipad|ipod/i.test(ua)) os = "iOS";
  else if (/android/i.test(ua)) os = "Android";
  else if (/mac os x|macintosh/i.test(ua)) os = "macOS";
  else if (/cros/i.test(ua)) os = "ChromeOS";
  else if (/linux/i.test(ua)) os = "Linux";

  let type = "desktop";
  if (/ipad|tablet|playbook|silk/i.test(lower)) type = "tablet";
  else if (/mobi|iphone|ipod|android.*mobile|windows phone/i.test(lower)) type = "mobile";
  else if (!ua) type = "unknown";

  return { browser, browserVersion, os, type, userAgent: ua.slice(0, 500) };
}

export function getRequestDevice(req) {
  const parsed = parseUserAgent(stringHeader(req, "user-agent") || "");
  const platform = decodedHeader(req, "x-client-platform");
  const language = decodedHeader(req, "x-client-language");
  const timezone = decodedHeader(req, "x-client-timezone");
  const screen = decodedHeader(req, "x-client-screen");
  const clientName = decodedHeader(req, "x-client-device-name");
  const clientType = decodedHeader(req, "x-client-device-type");
  const deviceId = decodedHeader(req, "x-client-device-id");

  const type =
    clientType === "mobile" || clientType === "tablet"
      ? clientType
      : parsed.type;

  return {
    deviceId: deviceId ? deviceId.slice(0, 100) : null,
    name:
      clientName?.slice(0, 120) ||
      (parsed.browser !== "Unknown browser" && parsed.os !== "Unknown OS"
        ? `${parsed.browser} on ${parsed.os}`
        : "Unknown device"),
    type,
    browser: parsed.browser,
    browserVersion: parsed.browserVersion,
    os: parsed.os,
    platform: platform?.slice(0, 80) || null,
    language: language?.slice(0, 40) || stringHeader(req, "accept-language")?.split(",")[0] || null,
    timezone: timezone?.slice(0, 80) || null,
    screen: screen?.slice(0, 40) || null,
    userAgent: parsed.userAgent || null,
  };
}

export function buildRequestContext(req) {
  const ip = getClientIp(req);
  return {
    ip,
    location: getRequestLocation(req, ip),
    device: getRequestDevice(req),
  };
}
