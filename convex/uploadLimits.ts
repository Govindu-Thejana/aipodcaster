// Upload rules shared by the server (enforced in convex/files.ts) and the client
// (early feedback in lib/image.ts). Keep this file free of server-only imports.

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMAGE_UPLOAD_LABEL = "5 MB";
