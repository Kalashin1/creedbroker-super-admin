# CreedMarket admin OTP Worker

This Cloudflare Worker sends login OTP and notification emails through Brevo. Production clients should call this Worker.

It also stores profile images, KYC documents, and support attachments in the Google Cloud Storage bucket configured in `wrangler.toml`. The service account needs the `Storage Object User` role on that bucket. The Worker validates the caller's Firebase session and limits private-file access to the owner or an admin before it reads or deletes an object.

## Secrets

Do not put the Brevo API key in `wrangler.toml`. Set it with Wrangler:

```powershell
npx wrangler secret put BREVO_API_KEY --config workers/otp/wrangler.toml
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY --config workers/otp/wrangler.toml
```

For local Worker testing, copy `.dev.vars.example` to `.dev.vars` and fill in the same values. Store the service-account private key as one quoted value with newlines written as `\n`. Do not commit `.dev.vars` or paste a service-account key into source files.

## Deploy

```powershell
npx wrangler deploy --config workers/otp/wrangler.toml
```

Then set `VITE_OTP_API_URL` to the Worker URL, for example `https://creedmarket-admin-otp.<account>.workers.dev`, and rebuild the admin app.

The Worker accepts `POST /api/send-otp` and `POST /api/send-email` with the Firebase ID token. Mail is sent to the signed-in account email.
