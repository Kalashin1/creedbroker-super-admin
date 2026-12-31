/// <reference types="@cloudflare/workers-types" />

interface Env {
  BREVO_API_KEY: string;
  BREVO_SENDER_EMAIL: string;
  BREVO_SENDER_NAME?: string;
  FIREBASE_API_KEY: string;
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS?: string;
  GCS_BUCKET_NAME: string;
  GCS_SERVICE_ACCOUNT_EMAIL: string;
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: string;
}

let cachedGcsToken = "";
let cachedGcsTokenExpiresAt = 0;

type UploadPurpose = "avatar" | "kyc" | "chat";

const allowedTypes: Record<UploadPurpose, Record<string, string>> = {
  avatar: { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" },
  kyc: { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" },
  chat: { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" },
};

const uploadLimits: Record<UploadPurpose, number> = {
  avatar: 5 * 1024 * 1024,
  kyc: 10 * 1024 * 1024,
  chat: 8 * 1024 * 1024,
};

const json = (
  status: number,
  body: unknown,
  origin: string | null,
  allowedOrigins: string[],
) => {
  const headers = new Headers({
    "Content-Type": "application/json",
  });
  if (origin && allowedOrigins.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-File-Name, X-Ticket-Id");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
  return new Response(JSON.stringify(body), { status, headers });
};

const parseAllowedOrigins = (value?: string) =>
  (value || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

const lookupFirebaseUser = async (apiKey: string, idToken: string) => {
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    },
  );
  const data = (await response.json()) as {
    users?: Array<{ localId?: string; email?: string }>;
    error?: { message?: string };
  };
  if (!response.ok || !data.users?.[0]?.localId) {
    throw new Error(data.error?.message || "Invalid session");
  }
  return data.users[0];
};

const readOtpCode = async (
  projectId: string,
  uid: string,
  idToken: string,
): Promise<string> => {
  const response = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${uid}/security/emailOTP`,
    {
      headers: { Authorization: `Bearer ${idToken}` },
    },
  );
  const data = (await response.json()) as {
    fields?: { code?: { stringValue?: string } };
    error?: { message?: string };
  };
  const code = data.fields?.code?.stringValue;
  if (!response.ok || !code) {
    throw new Error(data.error?.message || "OTP was not found");
  }
  return code;
};

const sendBrevoEmail = async (
  env: Env,
  toEmail: string,
  subject: string,
  textContent: string,
  htmlContent: string,
) => {
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) {
    throw new Error("Brevo is not configured");
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": env.BREVO_API_KEY,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      sender: {
        name: "CreedCapital",
        email: env.BREVO_SENDER_EMAIL,
      },
      to: [{ email: toEmail }],
      subject,
      textContent,
      htmlContent,
    }),
  });

  const data = (await response.json()) as { message?: string };
  if (!response.ok) {
    throw new Error(data.message || "Brevo rejected the email");
  }
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const requireSession = async (request: Request, env: Env) => {
  const authHeader = request.headers.get("Authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) {
    throw new Error("Missing session");
  }
  if (!env.FIREBASE_API_KEY || !env.FIREBASE_PROJECT_ID) {
    throw new Error("Firebase is not configured");
  }
  const user = await lookupFirebaseUser(env.FIREBASE_API_KEY, idToken);
  return { user, idToken };
};

const isAdmin = async (env: Env, uid: string, idToken: string) => {
  const result = await fetch(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/databases/(default)/documents/users/${encodeURIComponent(uid)}`,
    { headers: { Authorization: `Bearer ${idToken}` } },
  );
  if (!result.ok) return false;
  const profile = (await result.json()) as {
    fields?: { role?: { stringValue?: string } };
  };
  return profile.fields?.role?.stringValue === "admin";
};

const safeFileName = (value: string) =>
  value.replace(/[\\/\r\n"']/g, "_").slice(0, 120) || "upload";

const base64Url = (value: Uint8Array) => {
  let binary = "";
  value.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
};

const getGcsAccessToken = async (env: Env) => {
  if (cachedGcsToken && cachedGcsTokenExpiresAt > Date.now() + 60_000) return cachedGcsToken;
  if (!env.GCS_BUCKET_NAME || !env.GCS_SERVICE_ACCOUNT_EMAIL || !env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
    throw new Error("Google Cloud Storage is not configured on the Worker");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = base64Url(new TextEncoder().encode(JSON.stringify({
    iss: env.GCS_SERVICE_ACCOUNT_EMAIL,
    scope: "https://www.googleapis.com/auth/devstorage.read_write",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })));
  const unsigned = `${header}.${claims}`;
  const pem = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.replace(/\\n/g, "\n");
  const encodedKey = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const keyBytes = Uint8Array.from(atob(encodedKey), (char) => char.charCodeAt(0));
  const signingKey = await crypto.subtle.importKey(
    "pkcs8", keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false, ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signingKey, new TextEncoder().encode(unsigned));
  const assertion = `${unsigned}.${base64Url(new Uint8Array(signature))}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const data = await response.json() as { access_token?: string; expires_in?: number; error_description?: string };
  if (!response.ok || !data.access_token) throw new Error(data.error_description || "Google Cloud authentication failed");
  cachedGcsToken = data.access_token;
  cachedGcsTokenExpiresAt = Date.now() + (data.expires_in || 3600) * 1000;
  return cachedGcsToken;
};

const gcsObjectUrl = (env: Env, key: string) =>
  `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(env.GCS_BUCKET_NAME)}/o/${encodeURIComponent(key)}`;

const encodeRfc3986 = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

const signGcsDownloadUrl = async (env: Env, key: string, disposition: "inline" | "attachment", contentType = "application/octet-stream") => {
  if (!env.GCS_BUCKET_NAME || !env.GCS_SERVICE_ACCOUNT_EMAIL || !env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
    throw new Error("Google Cloud Storage is not configured on the Worker");
  }
  const now = new Date();
  const iso = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const date = iso.slice(0, 8);
  const scope = `${date}/auto/storage/goog4_request`;
  const objectPath = key.split("/").map(encodeRfc3986).join("/");
  const canonicalUri = `/${encodeRfc3986(env.GCS_BUCKET_NAME)}/${objectPath}`;
  const credential = `${env.GCS_SERVICE_ACCOUNT_EMAIL}/${scope}`;
  const queryParams: Record<string, string> = {
    "X-Goog-Algorithm": "GOOG4-RSA-SHA256",
    "X-Goog-Credential": credential,
    "X-Goog-Date": iso,
    "X-Goog-Expires": "604800",
    "X-Goog-SignedHeaders": "host",
    "response-content-disposition": disposition,
    "response-content-type": contentType,
  };
  const canonicalQuery = Object.entries(queryParams)
    .map(([name, value]) => [encodeRfc3986(name), encodeRfc3986(value)] as const)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  const canonicalRequest = `GET\n${canonicalUri}\n${canonicalQuery}\nhost:storage.googleapis.com\n\nhost\nUNSIGNED-PAYLOAD`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalRequest));
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const stringToSign = `GOOG4-RSA-SHA256\n${iso}\n${scope}\n${hash}`;
  const pem = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.replace(/\\n/g, "\n");
  const encodedKey = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const keyBytes = Uint8Array.from(atob(encodedKey), (char) => char.charCodeAt(0));
  const signingKey = await crypto.subtle.importKey("pkcs8", keyBytes, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signingKey, new TextEncoder().encode(stringToSign));
  const signatureHex = [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `https://storage.googleapis.com${canonicalUri}?${canonicalQuery}&X-Goog-Signature=${signatureHex}`;
};

const uploadGcsObject = async (env: Env, key: string, body: BodyInit, contentType: string, originalName: string) => {
  const token = await getGcsAccessToken(env);
  const url = new URL(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(env.GCS_BUCKET_NAME)}/o`);
  url.searchParams.set("uploadType", "media");
  url.searchParams.set("name", key);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": contentType,
      "Content-Disposition": `inline; filename="${originalName}"`,
    },
    body,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { error?: { message?: string } };
    throw new Error(data.error?.message || "Google Cloud Storage upload failed");
  }
};

const downloadGcsObject = async (env: Env, key: string) => {
  const token = await getGcsAccessToken(env);
  const url = new URL(gcsObjectUrl(env, key));
  url.searchParams.set("alt", "media");
  return fetch(url, { headers: { Authorization: `Bearer ${token}` } });
};

const getGcsObjectContentType = async (env: Env, key: string) => {
  const token = await getGcsAccessToken(env);
  const response = await fetch(gcsObjectUrl(env, key), { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(response.status === 404 ? "File not found" : "Could not read file metadata");
  const metadata = await response.json() as { contentType?: string };
  return metadata.contentType || "application/octet-stream";
};

const deleteGcsObject = async (env: Env, key: string) => {
  const token = await getGcsAccessToken(env);
  const response = await fetch(gcsObjectUrl(env, key), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok && response.status !== 404) {
    const data = await response.json().catch(() => ({})) as { error?: { message?: string } };
    throw new Error(data.error?.message || "Google Cloud Storage delete failed");
  }
};

const getPrivateFile = async (key: string, uid: string, idToken: string, env: Env) => {
  const parts = key.split("/");
  const isKyc = parts.length === 3 && parts[0] === "kyc";
  const isChat = parts.length === 3 && parts[0] === "chat";
  if ((!isKyc && !isChat) || parts.some((part) => !part || part === "." || part === "..")) return null;
  const admin = await isAdmin(env, uid, idToken);
  if (isKyc && parts[1] !== uid && !admin) return null;
  if (isChat && parts[1] !== uid && !admin) return null;
  return true;
};

const uploadFile = async (
  request: Request,
  env: Env,
  uid: string,
  idToken: string,
  origin: string | null,
  allowedOrigins: string[],
) => {
  const url = new URL(request.url);
  const purpose = url.searchParams.get("purpose") as UploadPurpose | null;
  if (!purpose || !(purpose in uploadLimits)) return json(400, { error: "Unsupported upload purpose" }, origin, allowedOrigins);

  const contentType = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  const extension = allowedTypes[purpose][contentType];
  const size = Number(request.headers.get("Content-Length") || 0);
  if (!extension) return json(415, { error: "File type is not allowed" }, origin, allowedOrigins);
  if (!size || size > uploadLimits[purpose]) {
    return json(413, { error: `File is empty or exceeds the ${Math.floor(uploadLimits[purpose] / 1024 / 1024)} MB limit` }, origin, allowedOrigins);
  }
  if (!request.body) return json(400, { error: "File body is missing" }, origin, allowedOrigins);

  const originalName = safeFileName(decodeURIComponent(request.headers.get("X-File-Name") || "upload"));
  const ticketId = request.headers.get("X-Ticket-Id") || "";
  let key: string;
  if (purpose === "avatar") {
    key = `avatars/${uid}`;
  } else if (purpose === "kyc") {
    key = `kyc/${uid}/${crypto.randomUUID()}`;
  } else {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(ticketId)) return json(400, { error: "Valid support ticket is required" }, origin, allowedOrigins);
    if (ticketId !== uid && !(await isAdmin(env, uid, idToken))) {
      return json(403, { error: "Not allowed to upload to this support ticket" }, origin, allowedOrigins);
    }
    key = `chat/${ticketId}/${crypto.randomUUID()}`;
  }

  const bytes = await request.arrayBuffer();
  const file = new File([bytes], originalName, { type: contentType });
  await uploadGcsObject(env, key, file, contentType, originalName);
  const signedUrl = purpose === "kyc" ? await signGcsDownloadUrl(env, key, "inline", contentType) : undefined;
  return json(201, { key, signedUrl, name: originalName, type: contentType, size }, origin, allowedOrigins);
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      const headers = new Headers();
      if (origin && allowedOrigins.includes(origin)) {
        headers.set("Access-Control-Allow-Origin", origin);
        headers.set("Vary", "Origin");
        headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-File-Name, X-Ticket-Id");
        headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      }
      return new Response(null, { status: 204, headers });
    }

    if (origin && !allowedOrigins.includes(origin)) {
      return json(403, { error: "Origin is not allowed" }, origin, allowedOrigins);
    }

    if (request.method === "GET" && url.pathname.startsWith("/public/avatars/")) {
      const uid = url.pathname.slice("/public/avatars/".length);
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return json(404, { error: "Avatar not found" }, origin, allowedOrigins);
      const file = await downloadGcsObject(env, `avatars/${uid}`);
      if (!file.ok) return json(file.status === 404 ? 404 : 502, { error: "Avatar not found" }, origin, allowedOrigins);
      const headers = new Headers(file.headers);
      headers.set("Cache-Control", "public, max-age=3600");
      headers.set("Access-Control-Allow-Origin", "*");
      return new Response(file.body, { status: file.status, headers });
    }

    if (url.pathname === "/api/files/upload" && request.method === "POST") {
      try {
        const { user, idToken } = await requireSession(request, env);
        return await uploadFile(request, env, user.localId!, idToken, origin, allowedOrigins);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Upload failed";
        const status = message === "Missing session" || message === "Invalid session" ? 401 : 500;
        return json(status, { error: message }, origin, allowedOrigins);
      }
    }

    if (url.pathname === "/api/files/download" && request.method === "GET") {
      try {
        const { user, idToken } = await requireSession(request, env);
        const key = url.searchParams.get("key") || "";
        const allowed = await getPrivateFile(key, user.localId!, idToken, env);
        if (!allowed) return json(403, { error: "File not found or access denied" }, origin, allowedOrigins);
        const upstream = await downloadGcsObject(env, key);
        if (!upstream.ok) return json(upstream.status, { error: "Google Cloud Storage could not return this file" }, origin, allowedOrigins);
        const headers = new Headers(upstream.headers);
        headers.set("Cache-Control", "private, no-store");
        if (origin) headers.set("Access-Control-Allow-Origin", origin);
        headers.set("Vary", "Origin");
        return new Response(upstream.body, { status: upstream.status, headers });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Download failed";
        const status = message === "Missing session" || message === "Invalid session" ? 401 : 500;
        return json(status, { error: message }, origin, allowedOrigins);
      }
    }

    if (url.pathname === "/api/files/signed-url" && request.method === "GET") {
      try {
        const { user, idToken } = await requireSession(request, env);
        const key = url.searchParams.get("key") || "";
        const allowed = await getPrivateFile(key, user.localId!, idToken, env);
        if (!allowed) return json(403, { error: "File not found or access denied" }, origin, allowedOrigins);
        const disposition = url.searchParams.get("disposition") === "attachment" ? "attachment" : "inline";
        const contentType = await getGcsObjectContentType(env, key);
        const signedUrl = await signGcsDownloadUrl(env, key, disposition, contentType);
        return json(200, { signedUrl, expiresIn: 604800 }, origin, allowedOrigins);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Could not create signed URL";
        const status = message === "Missing session" || message === "Invalid session" ? 401 : 500;
        return json(status, { error: message }, origin, allowedOrigins);
      }
    }

    if (url.pathname === "/api/files/delete" && request.method === "POST") {
      try {
        const { user, idToken } = await requireSession(request, env);
        const body = (await request.json().catch(() => ({}))) as { key?: string };
        const key = body.key || "";
        if (key.startsWith("avatars/")) {
          if (key !== `avatars/${user.localId}`) return json(403, { error: "Not allowed" }, origin, allowedOrigins);
          await deleteGcsObject(env, key);
          return json(200, { ok: true }, origin, allowedOrigins);
        }
        const allowed = await getPrivateFile(key, user.localId!, idToken, env);
        if (!allowed) return json(403, { error: "File not found or access denied" }, origin, allowedOrigins);
        await deleteGcsObject(env, key);
        return json(200, { ok: true }, origin, allowedOrigins);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Delete failed";
        const status = message === "Missing session" || message === "Invalid session" ? 401 : 500;
        return json(status, { error: message }, origin, allowedOrigins);
      }
    }

    if (
      url.pathname !== "/api/send-otp" &&
      url.pathname !== "/api/send-email" &&
      url.pathname !== "/"
    ) {
      return json(404, { error: "Not found" }, origin, allowedOrigins);
    }

    if (request.method !== "POST") {
      return json(405, { error: "Method not allowed" }, origin, allowedOrigins);
    }

    try {
      const { user, idToken } = await requireSession(request, env);
      const body = (await request.json().catch(() => ({}))) as {
        email?: string;
        subject?: string;
        message?: string;
      };
      const toEmail = (user.email || "").trim();
      if (!toEmail) {
        return json(
          400,
          { error: "Signed-in account has no email address" },
          origin,
          allowedOrigins,
        );
      }

      if (url.pathname === "/api/send-email") {
        const subject = (body.subject || "").trim();
        const message = (body.message || "").trim();
        if (!subject || !message) {
          return json(
            400,
            { error: "Subject and message are required" },
            origin,
            allowedOrigins,
          );
        }
        await sendBrevoEmail(
          env,
          toEmail,
          subject,
          message,
          `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a"><p>${escapeHtml(message)}</p></div>`,
        );
        return json(200, { ok: true, email: toEmail }, origin, allowedOrigins);
      }

      const requestedEmail = (body.email || toEmail).trim();
      if (requestedEmail !== toEmail) {
        return json(
          400,
          { error: "Email does not match the signed-in account" },
          origin,
          allowedOrigins,
        );
      }

      const code = await readOtpCode(
        env.FIREBASE_PROJECT_ID,
        user.localId!,
        idToken,
      );
      await sendBrevoEmail(
        env,
        toEmail,
        "Your CreedMarket verification code",
        `Your verification code is ${code}. It expires in 10 minutes.`,
        `
        <div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a">
          <p>Your CreedMarket verification code is:</p>
          <p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p>
          <p>This code expires in 10 minutes. If you did not try to sign in, ignore this email.</p>
        </div>
      `,
      );
      return json(200, { ok: true, email: toEmail }, origin, allowedOrigins);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to send email";
      const status = message === "Missing session" || message === "Invalid session"
        ? 401
        : 500;
      return json(status, { error: message }, origin, allowedOrigins);
    }
  },
};
