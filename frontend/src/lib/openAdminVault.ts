import type { Vault } from "@/components/vault/types";
import { db } from "@/lib/db";
import { setSession } from "@/lib/session";
import { useVaultStore } from "@/stores/useVaultStore";

/** Store an admin-issued vault session so /vault/:id opens without a password prompt. */
export async function persistOpenedVaultSession(result: {
  vault: Vault;
  token: string;
  expiresAt: string;
}): Promise<void> {
  const vaultId = result.vault.id;
  setSession(vaultId, result.token, result.expiresAt);
  const store = useVaultStore.getState();
  store.addKnownVault(vaultId);
  store.setSessionToken(vaultId, result.token);
  store.upsertVault(result.vault);
  await db.saveVault(result.vault);
  await db.setSetting("knownVaultIds", useVaultStore.getState().knownVaultIds);
}
