import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

interface BrevoEnv {
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  BREVO_SENDER_NAME?: string;
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
}

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

const sendJson = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
};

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
  env: BrevoEnv,
  toEmail: string,
  code: string,
) => {
  const senderEmail = env.BREVO_SENDER_EMAIL;
  if (!env.BREVO_API_KEY || !senderEmail) {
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
        name: env.BREVO_SENDER_NAME || "CreedMarket Admin",
        email: senderEmail,
      },
      to: [{ email: toEmail }],
      subject: "Your CreedMarket verification code",
      textContent: `Your verification code is ${code}. It expires in 10 minutes.`,
      htmlContent: `
        <div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a">
          <p>Your CreedMarket admin verification code is:</p>
          <p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p>
          <p>This code expires in 10 minutes. If you did not try to sign in, ignore this email.</p>
        </div>
      `,
    }),
  });

  const data = (await response.json()) as { message?: string; code?: string };
  if (!response.ok) {
    throw new Error(data.message || "Brevo rejected the email");
  }
};

export const brevoOtpPlugin = (env: BrevoEnv): Plugin => ({
  name: "brevo-otp",
  configureServer(server) {
    server.middlewares.use("/api/send-otp", async (req, res) => {
      if (req.method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }

      try {
        const authHeader = req.headers.authorization || "";
        const idToken = authHeader.startsWith("Bearer ")
          ? authHeader.slice(7)
          : "";
        if (!idToken) {
          sendJson(res, 401, { error: "Missing session" });
          return;
        }

        const apiKey = env.VITE_FIREBASE_API_KEY;
        const projectId = env.VITE_FIREBASE_PROJECT_ID;
        if (!apiKey || !projectId) {
          sendJson(res, 500, { error: "Firebase is not configured" });
          return;
        }

        const body = JSON.parse((await readBody(req)) || "{}") as {
          email?: string;
        };
        const user = await lookupFirebaseUser(apiKey, idToken);
        const toEmail = (body.email || user.email || "").trim();
        if (!toEmail || (user.email && toEmail !== user.email)) {
          sendJson(res, 400, { error: "Email does not match the signed-in account" });
          return;
        }

        const code = await readOtpCode(projectId, user.localId!, idToken);
        await sendBrevoEmail(env, toEmail, code);
        sendJson(res, 200, { ok: true, email: toEmail });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to send OTP email";
        sendJson(res, 500, { error: message });
      }
    });
  },
});
