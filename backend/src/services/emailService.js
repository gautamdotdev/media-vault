import { env } from "../config/config.js";
import { AppError } from "../utils/errors.js";
import { isSmtpliteConfigured, sendEmail } from "./smtpliteService.js";

export function isEmailConfigured() {
  return isSmtpliteConfigured();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function sendRecoveryCodeEmail({ to, vaultId, vaultName, code, expiresAt }) {
  if (!isEmailConfigured()) {
    throw new AppError(
      "Email recovery is not configured on this server. Set SMTPLITE_API_KEY and SMTPLITE_BASE_URL (or NC_SMTPLITE_API_KEY / NC_SMTPLITE_BASE_URL).",
      503,
      "EMAIL_NOT_CONFIGURED",
    );
  }
  const minutes = Math.max(
    1,
    Math.round((new Date(expiresAt).getTime() - Date.now()) / 60000),
  );
  const subject = `Media Vault recovery code for ${vaultId}`;
  const text = [
    `A password recovery was requested for your Media Vault "${vaultName || vaultId}".`,
    "",
    `Vault ID: ${vaultId}`,
    `Recovery code: ${code}`,
    "",
    `This code expires in ${minutes} minute(s). If you did not request this, you can ignore this email.`,
  ].join("\n");
  const vaultUrl = `${env.publicUrl.replace(/\/+$/, "")}/access`;
  const html = `
    <div style="font-family:system-ui,sans-serif;line-height:1.6;color:#111">
      <h2 style="margin:0 0 12px">Media Vault recovery</h2>
      <p>A password recovery was requested for <strong>${escapeHtml(vaultName || vaultId)}</strong>.</p>
      <p>Vault ID: <code>${escapeHtml(vaultId)}</code></p>
      <p style="font-size:24px;font-weight:700;letter-spacing:4px;margin:16px 0">${escapeHtml(code)}</p>
      <p><a href="${escapeHtml(vaultUrl)}" style="color:#2563eb">Open Media Vault</a></p>
      <p style="color:#555;font-size:13px">This code expires in ${minutes} minute(s). If you did not request it, ignore this email.</p>
    </div>
  `;
  return sendEmail({
    to,
    subject,
    text,
    html,
    metadata: { type: "vault_recovery", vaultId },
  });
}
