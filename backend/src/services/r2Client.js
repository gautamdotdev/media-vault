import crypto from "crypto";
import { AppError } from "../utils/errors.js";

/**
 * Minimal Cloudflare R2 (S3-compatible) client using AWS Signature v4.
 * No AWS SDK dependency: only presigned PUT/GET URLs and a few signed
 * metadata/upload requests are needed.
 */

const R2_REGION = "auto";
const R2_SERVICE = "s3";

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hmac(key, value) {
  return crypto.createHmac("sha256", key).update(value).digest();
}

function encodeRfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeKeyPath(key) {
  return String(key)
    .split("/")
    .map((part) => encodeRfc3986(part))
    .join("/");
}

function formatAmzDate(date) {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

function endpointUrl(credentials) {
  if (!credentials.endpoint) {
    throw new AppError("R2 endpoint is not configured for this account", 409, "ACCOUNT_INVALID");
  }
  return new URL(credentials.endpoint.replace(/\/$/, ""));
}

function signingKey(secretAccessKey, dateStamp) {
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, R2_REGION);
  const kService = hmac(kRegion, R2_SERVICE);
  return hmac(kService, "aws4_request");
}

function pathForBucket(credentials, key) {
  const base = endpointUrl(credentials);
  const basePath = base.pathname.replace(/\/$/, "");
  const keyPath = key ? `/${encodeKeyPath(key)}` : "";
  return `${basePath}/${encodeRfc3986(credentials.bucket)}${keyPath}` || "/";
}

function buildAuthorization({
  method,
  path,
  query = {},
  headers = {},
  payloadHash,
  credentials,
  now = new Date(),
}) {
  const base = endpointUrl(credentials);
  const amzDate = formatAmzDate(now);
  const dateStamp = amzDate.slice(0, 8);
  const host = base.host;
  const headerMap = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    ...Object.fromEntries(
      Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]),
    ),
  };
  const sortedHeaderKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((key) => `${key}:${headerMap[key].trim()}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((key) => `${encodeRfc3986(key)}=${encodeRfc3986(query[key])}`)
    .join("&");
  const canonicalRequest = [
    method,
    path,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${R2_REGION}/${R2_SERVICE}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = crypto
    .createHmac("sha256", signingKey(credentials.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");

  return {
    amzDate,
    headers: {
      ...headerMap,
      Authorization: `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

export function presignR2Url(credentials, method, key, { expiresIn = 3600 } = {}) {
  const base = endpointUrl(credentials);
  const path = pathForBucket(credentials, key);
  const now = new Date();
  const amzDate = formatAmzDate(now);
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${R2_REGION}/${R2_SERVICE}/aws4_request`;
  const host = base.host;
  const signedHeaders = "host";
  const payloadHash = "UNSIGNED-PAYLOAD";
  const query = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${credentials.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expiresIn),
    "X-Amz-SignedHeaders": signedHeaders,
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((name) => `${encodeRfc3986(name)}=${encodeRfc3986(query[name])}`)
    .join("&");
  const canonicalRequest = [
    method,
    path,
    canonicalQuery,
    `host:${host}\n`,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = crypto
    .createHmac("sha256", signingKey(credentials.secretAccessKey, dateStamp))
    .update(stringToSign)
    .digest("hex");
  return `${base.origin}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

async function r2Fetch(credentials, method, key, { body = null, headers = {} } = {}) {
  const base = endpointUrl(credentials);
  const path = pathForBucket(credentials, key);
  const payloadHash = body
    ? sha256Hex(body)
    : method === "PUT" || method === "POST"
      ? sha256Hex("")
      : "UNSIGNED-PAYLOAD";
  const { headers: signedHeaders } = buildAuthorization({
    method,
    path,
    headers,
    payloadHash,
    credentials,
  });
  const response = await fetch(`${base.origin}${path}`, {
    method,
    headers: signedHeaders,
    body,
  });
  return response;
}

export async function r2HeadBucket(credentials) {
  const response = await r2Fetch(credentials, "HEAD", null);
  if (!response.ok) {
    throw new AppError(
      `R2 bucket check failed (${response.status})`,
      response.status === 403 || response.status === 404 ? 400 : 502,
      "AUTH_FAILED",
    );
  }
  return true;
}

export async function r2HeadObject(credentials, key) {
  const response = await r2Fetch(credentials, "HEAD", key);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new AppError(`R2 object lookup failed (${response.status})`, 502, "STORAGE_ERROR");
  }
  return {
    contentLength: Number(response.headers.get("content-length")) || 0,
    contentType: response.headers.get("content-type") || null,
  };
}

export async function r2PutObject(credentials, key, body, contentType = "application/octet-stream") {
  const response = await r2Fetch(credentials, "PUT", key, {
    body,
    headers: { "content-type": contentType },
  });
  if (!response.ok) {
    throw new AppError(`R2 upload failed (${response.status})`, 502, "STORAGE_ERROR");
  }
  return true;
}

export async function r2DeleteObject(credentials, key) {
  const response = await r2Fetch(credentials, "DELETE", key);
  if (response.status === 404) return true;
  if (!response.ok) {
    throw new AppError(`R2 delete failed (${response.status})`, 502, "STORAGE_DELETE_FAILED");
  }
  return true;
}

export async function r2GetObjectBuffer(credentials, key) {
  const url = presignR2Url(credentials, "GET", key, { expiresIn: 300 });
  const response = await fetch(url);
  if (!response.ok) {
    throw new AppError(`R2 download failed (${response.status})`, 502, "STORAGE_ERROR");
  }
  return Buffer.from(await response.arrayBuffer());
}

export function r2PublicUrl(credentials, key) {
  const encodedKey = encodeKeyPath(key);
  if (credentials.publicBaseUrl) {
    return `${credentials.publicBaseUrl.replace(/\/$/, "")}/${encodedKey}`;
  }
  const base = endpointUrl(credentials);
  return `${base.origin}${pathForBucket(credentials, key)}`;
}
