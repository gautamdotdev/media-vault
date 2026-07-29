import type { Vault, VaultMap, MediaItem } from "@/components/vault/types";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

const request = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`${API_BASE_URL}${url}`, init);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || "Request failed");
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

export const api = {
  async getVaults(ids: string[]): Promise<VaultMap> {
    if (!ids.length) return {};
    const query = encodeURIComponent(ids.join(","));
    const data = await request<{ vaults: VaultMap }>(`/api/vaults?ids=${query}`);
    return data.vaults;
  },

  async createVault(payload: { name: string; password: string; description?: string }): Promise<Vault> {
    const data = await request<{ vault: Vault }>("/api/vaults", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return data.vault;
  },

  async accessVault(vaultId: string, password: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>("/api/vaults/access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vaultId, password }),
    });
    return data.vault;
  },

  async saveVault(vaultId: string, vault: Vault): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(vault),
    });
    return data.vault;
  },

  async getUploadSignature(payload: { folder?: string; resourceType?: string }): Promise<UploadSignatureResponse> {
    return request<UploadSignatureResponse>("/api/uploads/sign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  async addMediaToVault(vaultId: string, media: UploadedMediaItem[]): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
    }>(`/api/vaults/${vaultId}/media?${query.toString()}`);
    return data;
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

        xhr.open("POST", `${API_BASE_URL}/api/vaults/${vaultId}/media`);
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
    });
    return data.vault;
  },

  async removeMedia(vaultId: string, ids: string[]): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/media`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    return data.vault;
  },

  async clearAllMedia(vaultId: string): Promise<Vault> {
    const data = await request<{ vault: Vault }>(`/api/vaults/${vaultId}/all-media`, {
      method: "DELETE",
    });
    return data.vault;
  },

  async deleteVault(vaultId: string): Promise<void> {
    await request(`/api/vaults/${vaultId}`, { method: "DELETE" });
  },

  async updateShareSettings(
    vaultId: string,
    payload: { shareEnabled: boolean; shareConfig?: { type: "full" | "selected"; sharedIds: string[] } },
  ): Promise<{ shareCode: string; shareEnabled: boolean; shareConfig: any }> {
    return request(`/api/vaults/${vaultId}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  },

  async getSharedVault(shareCode: string): Promise<{ vault: Vault }> {
    return request(`/api/public/vault/${shareCode}`);
  },
};
