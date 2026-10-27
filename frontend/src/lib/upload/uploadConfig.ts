/**
 * Upload System v2 is enabled unless the deployment explicitly opts out.
 * Set `VITE_UPLOAD_V2=false` to keep the legacy upload pipeline.
 */
export const uploadV2Enabled = import.meta.env.VITE_UPLOAD_V2 !== "false";
