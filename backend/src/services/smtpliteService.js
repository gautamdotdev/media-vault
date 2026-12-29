import crypto from "crypto";
import { env } from "../config/config.js";
import { MailOutbox } from "../models/MailOutbox.js";
import { MailStatusLog } from "../models/MailStatusLog.js";
import { AppError } from "../utils/errors.js";

const TERMINAL_STATUSES = new Set(["sent", "failed", "suppressed"]);
const POLL_INTERVAL_MS = 2500;
const MAX_TRACK_MS = 120 * 1000;
const SSE_TTL_MS = 20 * 1000;

const activeTrackers = new Map();

export function isSmtpliteConfigured() {
  return Boolean(env.smtpliteApiKey && env.smtpliteBaseUrl);
}

function smtpliteUrl(path) {
  return `${env.smtpliteBaseUrl}${path}`;
}

function headers(extra = {}) {
  return {
    "x-api-key": env.smtpliteApiKey || "",
    Accept: "application/json",
    ...extra,
  };
}

function normalizeEmail(value) {
  if (!value) return "";
  const match = /<([^>]+)>/.exec(String(value));
  return (match ? match[1] : String(value)).trim().toLowerCase();
}

function normalizeStatus(raw) {
  const value = String(raw?.status || raw?.state || raw?.event || raw?.type || "").toLowerCase();
  if (["sent", "delivered", "completed", "success"].includes(value)) return "sent";
  if (["failed", "error", "bounced", "rejected"].includes(value)) return "failed";
  if (["suppressed", "suppressed_by_provider"].includes(value)) return "suppressed";
  if (["queued", "sending", "pending", "accepted"].includes(value)) return "sending";
  return null;
}

async function persistStatus(mail, { status, providerStatus, source, eventType, payload }) {
  if (!mail) return null;
  const now = new Date();
  const nextStatus = status || normalizeStatus(payload);
  const update = {
    lastCheckedAt: now,
    providerStatus: providerStatus || payload?.status || payload?.state || mail.providerStatus || null,
  };
  if (nextStatus) {
    update.status = nextStatus;
    if (nextStatus === "sent") update.sentAt = mail.sentAt || now;
    if (nextStatus === "failed") {
      update.error =
        payload?.error?.message ||
        payload?.error ||
        payload?.message ||
        payload?.lastError ||
        mail.error ||
        "Email delivery failed";
      if (typeof update.error !== "string") update.error = JSON.stringify(update.error);
    }
  }
  const event = {
    type: eventType || nextStatus || "status",
    status: nextStatus || mail.status,
    payload: payload || null,
    observedAt: now,
  };
  await MailOutbox.updateOne(
    { messageId: mail.messageId },
    {
      $set: update,
      $push: { events: { $each: [event], $slice: -50 } },
    },
  );
  await MailStatusLog.create({
    mailId: mail.messageId,
    providerMessageId: mail.providerMessageId || null,
    status: nextStatus || mail.status,
    eventType: event.type,
    source,
    payload: payload || null,
    observedAt: now,
  }).catch(() => {});
  return nextStatus;
}

async function pollStatusOnce(mail) {
  if (!mail?.providerMessageId) return null;
  let response;
  try {
    response = await fetch(smtpliteUrl(`/api/email/status/${encodeURIComponent(mail.providerMessageId)}`), {
      headers: headers(),
    });
  } catch (error) {
    await persistStatus(mail, {
      source: "error",
      eventType: "status_request_error",
      payload: { message: String(error?.message || error) },
    });
    return null;
  }
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  if (!data) return null;
  const status = normalizeStatus(data);
  await persistStatus(mail, {
    status,
    providerStatus: data.status || data.state || null,
    source: "poll",
    eventType: data.status || data.state || "status",
    payload: data,
  });
  return status;
}

/**
 * Listen to SMTPLite SSE events for a short window. Any event that reaches a
 * terminal state ends tracking; otherwise the caller falls back to polling.
 */
async function listenForEvents(mail) {
  if (!mail?.providerMessageId) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SSE_TTL_MS);
  try {
    const response = await fetch(
      smtpliteUrl(`/api/email/events/${encodeURIComponent(mail.providerMessageId)}`),
      {
        headers: headers({ Accept: "text/event-stream" }),
        signal: controller.signal,
      },
    );
    if (!response.ok || !response.body) return null;

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let lastStatus = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() || "";
      for (const chunk of chunks) {
        const dataLines = chunk
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim());
        if (!dataLines.length) continue;
        const raw = dataLines.join("\n");
        if (!raw || raw === "[DONE]") continue;
        let payload;
        try {
          payload = JSON.parse(raw);
        } catch {
          payload = { status: raw };
        }
        const status = normalizeStatus(payload);
        await persistStatus(mail, {
          status,
          providerStatus: payload.status || payload.state || null,
          source: "sse",
          eventType: payload.event || payload.type || payload.status || "event",
          payload,
        });
        if (status) lastStatus = status;
        if (status && TERMINAL_STATUSES.has(status)) {
          controller.abort();
          return status;
        }
      }
    }
    return lastStatus;
  } catch {
    // Abort/timeout or stream error falls back to polling.
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function trackDelivery(mail) {
  if (!mail?.providerMessageId || activeTrackers.has(mail.messageId)) return;
  const done = (async () => {
    const startedAt = Date.now();
    let terminal = null;
    try {
      terminal = await listenForEvents(mail);
      while (!terminal && Date.now() - startedAt < MAX_TRACK_MS) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        if (Date.now() - startedAt >= MAX_TRACK_MS) break;
        const status = await pollStatusOnce(mail);
        if (status && TERMINAL_STATUSES.has(status)) {
          terminal = status;
          break;
        }
      }
    } finally {
      activeTrackers.delete(mail.messageId);
    }
    return terminal;
  })().catch(() => null);
  activeTrackers.set(mail.messageId, done);
}

export async function sendEmail({
  to,
  subject,
  html,
  text,
  from = null,
  metadata = null,
}) {
  if (!isSmtpliteConfigured()) {
    throw new AppError(
      "Email recovery is not configured on this server. Set SMTPLITE_API_KEY and SMTPLITE_BASE_URL (or NC_SMTPLITE_API_KEY / NC_SMTPLITE_BASE_URL).",
      503,
      "EMAIL_NOT_CONFIGURED",
    );
  }

  const messageId = `mail_${crypto.randomUUID()}`;
  const outbox = await MailOutbox.create({
    messageId,
    to,
    from,
    subject,
    html: html || "",
    text: text || "",
    status: "queued",
    metadata,
  });

  const ensureSent = async () => {
    await MailOutbox.updateOne(
      { messageId },
      {
        $set: { status: "failed", error: "SMTPLite send request did not complete" },
      },
    );
  };

  let response;
  try {
    response = await fetch(smtpliteUrl("/api/email/send"), {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ to, subject, html: html || "", text: text || "" }),
    });
  } catch (error) {
    await ensureSent();
    throw new AppError(
      `Could not reach the SMTPLite email service: ${error?.message || error}`,
      503,
      "EMAIL_SERVICE_UNAVAILABLE",
    );
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.id) {
    const message =
      data?.message || data?.error || `SMTPLite rejected the email (HTTP ${response.status})`;
    await MailOutbox.updateOne(
      { messageId },
      {
        $set: {
          status: "failed",
          error: String(message).slice(0, 500),
          attempts: 1,
          lastCheckedAt: new Date(),
        },
      },
    );
    await MailStatusLog.create({
      mailId: messageId,
      status: "failed",
      eventType: "send_rejected",
      source: "send",
      payload: data || { status: response.status },
    }).catch(() => {});
    throw new AppError(`Email delivery failed: ${message}`, 502, "EMAIL_SEND_FAILED");
  }

  const providerSender =
    data.sender || data.from || data.senderEmail || data.emailFrom || null;
  const expectedFrom = normalizeEmail(env.smtpliteFrom);
  if (providerSender && expectedFrom && normalizeEmail(providerSender) !== expectedFrom) {
    console.warn(
      `[smtplite] Provider-reported sender "${providerSender}" differs from expected "${env.smtpliteFrom}"`,
    );
  }

  const providerStatus = data.status || data.state || "queued";
  await MailOutbox.updateOne(
    { messageId },
    {
      $set: {
        providerMessageId: String(data.id),
        providerStatus,
        providerSender: providerSender ? String(providerSender) : null,
        status: TERMINAL_STATUSES.has(normalizeStatus(data)) ? normalizeStatus(data) : "sending",
        attempts: 1,
        lastCheckedAt: new Date(),
        error: null,
      },
      $push: {
        events: {
          $each: [
            {
              type: "accepted",
              status: normalizeStatus(data) || "sending",
              payload: data,
              observedAt: new Date(),
            },
          ],
          $slice: -50,
        },
      },
    },
  );
  await MailStatusLog.create({
    mailId: messageId,
    providerMessageId: String(data.id),
    status: normalizeStatus(data) || "sending",
    eventType: "accepted",
    source: "send",
    payload: data,
    observedAt: new Date(),
  }).catch(() => {});

  const mail = {
    messageId,
    providerMessageId: String(data.id),
    status: "sending",
  };

  const currentStatus = normalizeStatus(data);
  if (!currentStatus || !TERMINAL_STATUSES.has(currentStatus)) {
    void trackDelivery(mail);
  }

  return {
    messageId,
    providerMessageId: String(data.id),
    status: currentStatus || "sending",
    providerStatus,
    providerSender: providerSender ? String(providerSender) : null,
  };
}

export async function getMailDeliveryStatus(messageId) {
  if (!messageId) return null;
  const mail = await MailOutbox.findOne({ messageId }).lean();
  if (!mail) return null;
  const logs = await MailStatusLog.find({ mailId: messageId })
    .sort({ observedAt: 1 })
    .limit(200)
    .lean();
  return {
    messageId: mail.messageId,
    providerMessageId: mail.providerMessageId || null,
    to: mail.to,
    from: mail.providerSender || mail.from || null,
    subject: mail.subject,
    status: mail.status,
    providerStatus: mail.providerStatus || null,
    providerSender: mail.providerSender || null,
    error: mail.error || null,
    attempts: mail.attempts || 0,
    sentAt: mail.sentAt || null,
    lastCheckedAt: mail.lastCheckedAt || null,
    events: (mail.events || []).map((event) => ({
      type: event.type,
      status: event.status,
      payload: event.payload,
      observedAt: event.observedAt,
    })),
    statusLog: logs.map((entry) => ({
      status: entry.status,
      eventType: entry.eventType,
      source: entry.source,
      observedAt: entry.observedAt,
      payload: entry.payload,
    })),
  };
}

export async function waitForMailDelivery(messageId, { timeoutMs = 0 } = {}) {
  if (!timeoutMs) return getMailDeliveryStatus(messageId);
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const status = await getMailDeliveryStatus(messageId);
    if (!status || TERMINAL_STATUSES.has(status.status)) return status;
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  return getMailDeliveryStatus(messageId);
}
