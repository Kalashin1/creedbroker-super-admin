import { auth } from "../lib/firebase";

export type StoragePurpose = "images" | "documents" | "chat";

const storageApiUrl = (
  import.meta.env.VITE_FILE_STORAGE_API_URL || import.meta.env.VITE_OTP_API_URL || ""
).replace(/\/$/, "");

const getStorageApiUrl = () => {
  if (!storageApiUrl) {
    throw new Error("File storage is not configured. Set VITE_FILE_STORAGE_API_URL to the Cloudflare Worker URL.");
  }
  return storageApiUrl;
};

const getToken = async () => {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in again before uploading or viewing files.");
  return user.getIdToken();
};

/** Uploads through the authenticated Worker; Cloudinary credentials stay server-side. */
export const uploadFile = async (
  purpose: StoragePurpose,
  _legacyPath: string,
  file: File,
  options: { ticketId?: string } = {},
): Promise<string> => {
  const token = await getToken();
  const category = purpose === "images" ? "avatar" : purpose === "documents" ? "kyc" : "chat";
  const headers = new Headers({
    Authorization: `Bearer ${token}`,
    "Content-Type": file.type,
    "X-File-Name": encodeURIComponent(file.name),
  });
  if (options.ticketId) headers.set("X-Ticket-Id", options.ticketId);

  const response = await fetch(`${getStorageApiUrl()}/api/files/upload?purpose=${category}`, {
    method: "POST",
    headers,
    body: file,
  });
  const result = (await response.json().catch(() => ({}))) as { key?: string; signedUrl?: string; error?: string };
  if (!response.ok || !result.key) {
    throw new Error(result.error || `File upload failed (${response.status})`);
  }
  if (category === "kyc" && result.signedUrl) return result.signedUrl;
  return result.key.includes("|") ? `cld://${result.key}` : `gcs://${result.key}`;
};

const getObjectKey = (reference: string) => {
  if (reference.startsWith("gcs://")) return reference.slice(6);
  if (reference.startsWith("cld://")) return reference.slice(6);
  if (reference.startsWith("r2://")) return reference.slice(5);
  try {
    const url = new URL(reference);
    if (url.hostname === "storage.googleapis.com") {
      return url.pathname.split("/").slice(2).map(decodeURIComponent).join("/");
    }
  } catch { /* Keep legacy URL references unchanged. */ }
  return reference;
};

/** Fetches a private Cloudinary asset after the Worker checks Firebase access. */
export const downloadStoredFile = async (reference: string): Promise<Blob> => {
  const key = getObjectKey(reference);
  const token = await getToken();
  const response = await fetch(
    `${getStorageApiUrl()}/api/files/download?key=${encodeURIComponent(key)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    const result = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(result.error || `File download failed (${response.status})`);
  }
  return response.blob();
};

/** Creates a short-lived, Firebase-authorized GCS URL for admin preview/download. */
export const getSignedStoredFileUrl = async (
  reference: string,
  disposition: "inline" | "attachment" = "inline",
): Promise<string> => {
  const key = getObjectKey(reference);
  const token = await getToken();
  const response = await fetch(
    `${getStorageApiUrl()}/api/files/signed-url?key=${encodeURIComponent(key)}&disposition=${disposition}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const result = (await response.json().catch(() => ({}))) as { signedUrl?: string; error?: string };
  if (!response.ok || !result.signedUrl) {
    throw new Error(result.error || `Signed file URL failed (${response.status})`);
  }
  return result.signedUrl;
};

/** Public read route for profile photos; uploads remain authenticated. */
export const getAvatarUrl = (uid: string) =>
  `${getStorageApiUrl()}/public/avatars/${encodeURIComponent(uid)}`;

export const isStoredFileReference = (value?: string | null): boolean =>
  Boolean(value?.startsWith("gcs://") || value?.startsWith("cld://") || value?.startsWith("r2://") || value?.startsWith("https://storage.googleapis.com/"));

export const deleteFile = async (reference: string): Promise<void> => {
  const key = getObjectKey(reference);
  const token = await getToken();
  const response = await fetch(`${getStorageApiUrl()}/api/files/delete`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
  if (!response.ok) {
    const result = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(result.error || `File delete failed (${response.status})`);
  }
};
