import type { Vault, VaultMap, MediaItem } from "@/components/vault/types";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import { authHeaders } from "./session";
import { getDeviceHeaders } from "./deviceInfo";

let base = (import.meta.env.VITE_API_BASE_URL ?? "").trim();
if (import.meta.env.PROD && !base) {
  console.error("[api] VITE_API_BASE_URL is not set. Set it in Vercel and redeploy the frontend.");
}
while (base.endsWith("/")) base = base.slice(0, -1);
if (base.endsWith("/api")) base = base.slice(0, -4);
export const API_BASE = base;
export const apiUrl = (path: string) => API_BASE + (path.startsWith("/") ? path : "/" + path);

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const url = apiUrl(path);
  if (!import.meta.env.PROD) {
    console.log(`[api] ${init?.method || "GET"} ${url}`);
  }
  const headers = new Headers(init?.headers);
  Object.entries(getDeviceHeaders()).forEach(([key, value]) => {
    if (value && !headers.has(key)) headers.set(key, value);
  });
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    const text = await response.text();
    let message = text || "Request failed";
    try {
      const data = JSON.parse(text);
      // A shape without `success` means this isn't the Media Vault API — almost
      // always a wrong VITE_API_BASE_URL (wrong port or another local project).
      if (data.error && data.success === undefined) {
        message = `${data.error} — ${url} is not the Media Vault API. Check VITE_API_BASE_URL and that the backend is running.`;
      } else {
        message = data.message || message;
      }
    } catch { /* ignore */ }
    const err = new Error(message) as Error & { status?: number; url?: string };
    err.status = response.status;
    err.url = url;
    throw err;
  }
  return response.json();
};

export interface UploadSignatureResponse {
  signature: string;
  timestamp: number;
  api_key: string;
  cloud_name: string;
  folder: string;
  resource_type: string;
  public_id: string;
  chunked: boolean;
  chunk_size: number;
  total_chunks: number;
  max_file_size: number;
}

export interface UploadedMediaItem {
  id: string;
  type: 'image' | 'video';
  name: string;
  size: string;
  date: string;
  url: string;
  public_id: string;
  duration?: string;
  cloudinaryPublicId: string;
}

export interface AccessVaultResult {
  success: boolean;
  vault?: Vault;
  token?: string;
  expiresAt?: string;
  biometricRequired?: boolean;
  pendingToken?: string;
  vaultId?: string;
  setupRequired?: boolean;
}

export interface BiometricCredentialInfo {
  credentialId: string;
  deviceName: string;
  deviceType: 'singleDevice' | 'multiDevice';
  backedUp: boolean;
  lastUsedAt: string | null;
  registeredAt: string;
}

export interface BiometricStatus {
  required: boolean;
  hasRecoveryCodes: boolean;
  remainingRecoveryCodes: number;
  credentials: BiometricCredentialInfo[];
}

export interface BiometricSessionResult {
  success: boolean;
  vault: Vault;
  token: string;
  expiresAt: string;
}

export type ActivityCategory = "security" | "share" | "media" | "vault" | "settings";
export type ActivityStatus = "success" | "failed" | "warning";
export type ActivitySeverity = "info" | "success" | "warning" | "critical";

export interface ActivityLogEntry {
  id: string;
  action: string;
  category: ActivityCategory;
  severity: ActivitySeverity;
  status: ActivityStatus;
  summary: string;
  actor: {
    type?: "owner" | "device" | "shared-link" | "system" | "unknown";
    name?: string;
    credentialId?: string | null;
  };
  ip: string | null;
  location: {
    city?: string | null;
    region?: string | null;
    country?: string | null;
    countryCode?: string | null;
    timezone?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    source?: string;
  };
  device: {
    deviceId?: string | null;
    name?: string;
    type?: "desktop" | "mobile" | "tablet" | "unknown";
    browser?: string;
    browserVersion?: string | null;
    os?: string;
    platform?: string | null;
    language?: string | null;
    timezone?: string | null;
    screen?: string | null;
    userAgent?: string | null;
  };
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ActivityLogResponse {
  success: boolean;
  logs: ActivityLogEntry[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
  summary: {
    total: number;
    security: number;
    failed: number;
    devices: number;
    lastLoginAt: string | null;
  };
}

export interface CreateVaultResult {
  success: boolean;
  vault: Vault;
  token: string;
  expiresAt: string;
  setupRequired?: boolean;
  recoveryCodes?: string[];
}

export const api = {
  async getVaults(ids: string[]): Promise<VaultMap> {
    if (!ids.length) return {};
    const query = encodeURIComponent(ids.join(","));
    const data = await request<{ vaults: VaultMap }>(`/api/vaults?ids=${query}`);
    return data.vaults;
  },

  async createVault(payload: { name: string; password: string; description?: string; biometricRequired?: boolean }): Promise<CreateVaultResult> {
    return request<CreateVaultResult>("/api/vaults", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  async accessVault(vaultId: string, password: string): Promise<AccessVaultResult> {
    return request<AccessVaultResult>("/api/vaults/access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vaultId, password }),
    });
  },

  async getVaultBySession(vaultId: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}`, {
      headers: authHeaders(vaultId),
    });
    return data.vault;
  },

  async saveVault(vaultId: string, vault: Vault): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify(vault),
    });
    return data.vault;
  },

  async getUploadSignature(payload: {
    vaultId: string;
    fileName: string;
    fileSize: number;
    resourceType?: string;
  }): Promise<UploadSignatureResponse> {
    return request<UploadSignatureResponse>("/api/uploads/sign", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(payload.vaultId) },
      body: JSON.stringify(payload),
    });
  },

  async getChunkUploadSignature(payload: {
    vaultId: string;
    publicId: string;
    chunkIndex: number;
    totalChunks: number;
    fileSize: number;
    resourceType?: string;
  }): Promise<UploadSignatureResponse> {
    return request<UploadSignatureResponse>("/api/uploads/sign-chunk", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(payload.vaultId) },
      body: JSON.stringify(payload),
    });
  },

  async addMediaToVault(vaultId: string, media: UploadedMediaItem[]): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ media }),
    });
    return data.vault;
  },

  async getVaultMedia(
    vaultId: string,
    params: { page?: number; limit?: number; filter?: string; sort?: string; search?: string } = {}
  ): Promise<{ media: MediaItem[]; pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } }> {
    const query = new URLSearchParams();
    if (params.page) query.set('page', params.page.toString());
    if (params.limit) query.set('limit', params.limit.toString());
    if (params.filter) query.set('filter', params.filter);
    if (params.sort) query.set('sort', params.sort);
    if (params.search) query.set('search', params.search);
    
    const data = await request<{ 
      media: MediaItem[]; 
      pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } 
    }>(`/api/vaults/${vaultId}/media?${query.toString()}`, {
      headers: authHeaders(vaultId),
    });
    return data;
  },

  async getActivityLogs(
    vaultId: string,
    params: {
      page?: number;
      limit?: number;
      category?: ActivityCategory | "all";
      status?: ActivityStatus | "all";
      search?: string;
      action?: string;
    } = {},
  ): Promise<ActivityLogResponse> {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.category && params.category !== "all") query.set("category", params.category);
    if (params.status && params.status !== "all") query.set("status", params.status);
    if (params.search) query.set("search", params.search);
    if (params.action) query.set("action", params.action);
    return request<ActivityLogResponse>(`/api/vaults/${vaultId}/logs?${query.toString()}`, {
      headers: authHeaders(vaultId),
    });
  },

  async logActivity(
    vaultId: string,
    action: "vault_locked" | "vault_exported",
    details?: Record<string, unknown>,
  ): Promise<{ success: boolean }> {
    return request(`/api/vaults/${vaultId}/logs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ action, details }),
    });
  },

  async getSharedVaultMedia(
    shareCode: string,
    params: { page?: number; limit?: number; filter?: string; search?: string } = {}
  ): Promise<{ media: MediaItem[]; pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } }> {
    const query = new URLSearchParams();
    if (params.page) query.set('page', params.page.toString());
    if (params.limit) query.set('limit', params.limit.toString());
    if (params.filter) query.set('filter', params.filter);
    if (params.search) query.set('search', params.search);
    
    const data = await request<{ 
      media: MediaItem[]; 
      pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean } 
    }>(`/api/public/vault/${shareCode}/media?${query.toString()}`);
    return data;
  },

  async uploadMedia(
    vaultId: string,
    files: File[],
    onProgress?: (fileIndex: number, percent: number, bytesLoaded: number, bytesTotal: number) => void,
  ): Promise<Vault> {
    const uploadOne = (file: File, index: number, attempt = 0): Promise<Vault> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const formData = new FormData();
        formData.append("files", file);

        xhr.upload.addEventListener("progress", (event) => {
          if (event.lengthComputable && onProgress) {
            const percent = Math.round((event.loaded / event.total) * 100);
            onProgress(index, percent, event.loaded, event.total);
          }
        });

        xhr.addEventListener("load", () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              const data = JSON.parse(xhr.responseText);
              onProgress?.(index, 100, file.size, file.size);
              resolve(data.vault);
            } catch {
              reject(new Error("Failed to parse response"));
            }
          } else {
            let errMsg = xhr.statusText || `Upload failed (HTTP ${xhr.status})`;
            try {
              const errData = JSON.parse(xhr.responseText);
              if (errData.message) errMsg = errData.message;
            } catch { /* ignore parse failures */ }

            const isClientError = xhr.status >= 400 && xhr.status < 500;
            if (attempt < 1 && !isClientError) {
              setTimeout(() => uploadOne(file, index, attempt + 1).then(resolve, reject), 1500);
            } else {
              reject(new Error(errMsg));
            }
          }
        });

        xhr.addEventListener("error", () => {
          if (attempt < 1) {
            setTimeout(() => uploadOne(file, index, attempt + 1).then(resolve, reject), 1500);
          } else {
            reject(new Error("Network error"));
          }
        });

        xhr.open("POST", apiUrl(`/api/vaults/${vaultId}/media`));
        const token = authHeaders(vaultId).Authorization;
        if (token) xhr.setRequestHeader("Authorization", token);
        Object.entries(getDeviceHeaders()).forEach(([key, value]) => {
          if (value) xhr.setRequestHeader(key, value);
        });
        xhr.send(formData);
      });

    const results = await Promise.all(files.map((file, idx) => uploadOne(file, idx)));
    const allMedia = results.flatMap((v) => v.media);
    const seen = new Set<string>();
    const mergedMedia = allMedia.filter((m) => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
    return { ...results[results.length - 1], media: mergedMedia };
  },

  async toggleStar(vaultId: string, mediaId: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/media/${mediaId}/star`, {
      method: "PATCH",
      headers: authHeaders(vaultId),
    });
    return data.vault;
  },

  async removeMedia(vaultId: string, ids: string[]): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/media`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ ids }),
    });
    return data.vault;
  },

  async clearAllMedia(vaultId: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/all-media`, {
      method: "DELETE",
      headers: authHeaders(vaultId),
    });
    return data.vault;
  },

  async deleteVault(vaultId: string): Promise<void> {
    await request(`/api/vaults/${vaultId}`, { method: "DELETE", headers: authHeaders(vaultId) });
  },

  async updateShareSettings(
    vaultId: string,
    payload: { shareEnabled: boolean; shareConfig?: { type: "full" | "selected"; sharedIds: string[] } },
  ): Promise<{
    shareCode: string;
    shareEnabled: boolean;
    shareConfig: { type: "full" | "selected"; sharedIds: string[] };
  }> {
    return request(`/api/vaults/${vaultId}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify(payload),
    });
  },

  async getSharedVault(shareCode: string): Promise<{ vault: Vault }> {
    return request(`/api/public/vault/${shareCode}`);
  },

  async beginBiometricRegistration(
    vaultId: string,
  ): Promise<{
    options: PublicKeyCredentialCreationOptionsJSON;
    recoveryCodes?: string[];
  }> {
    return request("/api/biometric/register/options", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ vaultId }),
    });
  },

  async finishBiometricRegistration(
    vaultId: string,
    response: RegistrationResponseJSON,
    deviceName?: string,
  ): Promise<{ success: boolean; vault: Vault }> {
    return request("/api/biometric/register/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(vaultId) },
      body: JSON.stringify({ vaultId, response, deviceName }),
    });
  },

  async beginBiometricAuthentication(
    vaultId: string,
    pendingToken: string,
  ): Promise<{ options: PublicKeyCredentialRequestOptionsJSON }> {
    return request("/api/biometric/authenticate/options", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pendingToken}` },
      body: JSON.stringify({ vaultId }),
    });
  },

  async finishBiometricAuthentication(
    vaultId: string,
    pendingToken: string,
    response: AuthenticationResponseJSON,
  ): Promise<BiometricSessionResult> {
    return request("/api/biometric/authenticate/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pendingToken}` },
      body: JSON.stringify({ vaultId, response }),
    });
  },

  async recoverVaultWithCode(
    vaultId: string,
    pendingToken: string,
    recoveryCode: string,
  ): Promise<BiometricSessionResult & { remainingRecoveryCodes: number }> {
    return request("/api/biometric/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pendingToken}` },
      body: JSON.stringify({ vaultId, recoveryCode }),
    });
  },

  async getBiometricStatus(vaultId: string): Promise<{ biometric: BiometricStatus }> {
    return request("/api/biometric/status", { headers: authHeaders(vaultId) });
  },

  async deleteBiometricCredential(vaultId: string, credentialId: string): Promise<{ success: boolean; remaining: number }> {
    return request(`/api/biometric/credentials/${encodeURIComponent(credentialId)}`, {
      method: "DELETE",
      headers: authHeaders(vaultId),
    });
  },

  async regenerateRecoveryCodes(vaultId: string): Promise<{ success: boolean; recoveryCodes: string[] }> {
    return request("/api/biometric/recovery-codes", {
      method: "POST",
      headers: authHeaders(vaultId),
    });
  },

  async disableBiometric(vaultId: string): Promise<{ success: boolean; vault: Vault }> {
    return request("/api/biometric", {
      method: "DELETE",
      headers: authHeaders(vaultId),
    });
  },
};
