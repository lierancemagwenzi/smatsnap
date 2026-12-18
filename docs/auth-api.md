# Auth API

Base: `http://<host>:8010/api`. JSON bodies. Errors are `{ "message": "..." }`.

`user` objects: `{ id, name, lastname, email, user_type: "creator"|"client", status, email_verified_at }`.

| Step | Request | Success |
|---|---|---|
| Check email | `POST /registration/check-email` `{email}` | `{available}` |
| Register | `POST /registration/register` `{name, lastname, email, password, user_type}` | **201** OTP-step body (below). 409 if email taken. Password: 8+ chars, letter + number |
| Login | `POST /auth/login` `{email, password}` | Verified: `{requires_otp:false, token, refresh_token, user}`. Unverified: OTP-step body. 401 bad credentials |
| Verify OTP | `POST /auth/verify-otp` · Bearer `otp_token` · `{otp}` | `{token, refresh_token, user}` (sets `email_verified_at`) |
| Resend OTP | `POST /auth/resend-otp` · Bearer `otp_token` | `{message, resend_in}`; 429 during cooldown |
| Forgot password | `POST /auth/forgot-password` `{email}` | Always `{message, resend_in}` |
| Verify reset code | `POST /auth/verify-reset-otp` `{email, otp}` | `{reset_token}` |
| Reset password | `POST /auth/reset-password` · Bearer `reset_token` · `{password}` | `{token, refresh_token, user}`; other devices are signed out; token is single-use |
| Refresh | `POST /auth/refresh-token` `{refresh_token}` | `{token, refresh_token, user}` (rotated; replaying an old refresh token revokes the session) |
| Logout | `POST /auth/logout` · Bearer access | `{message}` |
| Account | `GET /auth/get-account` · Bearer access | `{user}` |

OTP-step body: `{ message, requires_otp: true, otp_token, resend_in, user }`.

OTP codes: 6 digits, 10-minute expiry, 5 wrong attempts max, 60 s between sends. Access tokens last 1 h, refresh tokens 30 days.

## Sign in with Apple

`POST /api/auth/apple` (no auth) — body `{ identity_token, authorization_code?, name?, lastname?, create? }` from the iOS app's Apple credential.

- The identity token is checked against Apple's public keys: issuer `https://appleid.apple.com`, audience in `APPLE_CLIENT_IDS` (default the bundle id `com.smatechgroup.mediaspace`), not expired.
- The account is found by Apple ID (`users.apple_sub`), else by the verified email Apple shares, which links it. **Any role signs in** (photographers too) → `200 { token, refresh_token, user, created: false }`. Admins and inactive accounts → `403`. An email already linked to another Apple ID → `409`.
- No account: **only clients sign up.** With `create: true` a verified client account is made (no password; name from Apple's first authorization, else "creaMob client") → `201 { …, created: true }`. Without it → `404 { code: "APPLE_NO_ACCOUNT" }` (the login screen then offers a client account). Photographers sign up with email, because they need payout details.
- Apple-only accounts have no password: email login answers `401` until they set one with forgot-password.
- Token revocation (App Store rule): with `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` set, the authorization code is exchanged for an Apple refresh token (stored encrypted with `TOKEN_ENCRYPTION_KEY`), and account deletion revokes it and clears `apple_sub`. Without those keys, sign-in works and revocation is skipped.

## Google sign-in

`POST /api/auth/google` (no auth) — body `{ id_token, create? }` from the app's Google account. **Same rules as Apple** (one shared code path in `RegistrationHandler.socialSignIn`): any role signs in (by `users.google_sub`, or the verified Google email → linked); only clients sign up with `create: true` (name from the token); otherwise `404 { code: "GOOGLE_NO_ACCOUNT" }`. An email already linked to another Google account → `409`; an unverified Google email can't sign up → `400`.

- The token is checked against Google's public keys: issuer `accounts.google.com`, audience in `GOOGLE_CLIENT_IDS` — the **iOS** OAuth client (tokens from iPhones) and the **Web** OAuth client the app passes as `serverClientId` (tokens from Android). With `GOOGLE_CLIENT_IDS` empty every Google token is refused.
- Nothing to revoke on deletion; `google_sub` is cleared with the rest of the account.
- An account can have Apple and Google both linked (matched by the same verified email).

## Account deletion

Required by the App Store and Google Play: in the app, and on a public web page that works without the app.

| Action | Request | Response |
|---|---|---|
| Delete (in app) | `DELETE /auth/account` · Bearer access (guests too) | `{message}` |
| Request (web) | `POST /account-deletion/request` `{email}` | Always `{message, resend_in}`; emails a code if the account exists |
| Verify (web) | `POST /account-deletion/verify` `{email, otp}` | `{deletion_token, user:{name, email, user_type}}` (15 min); OTP errors as for login codes |
| Confirm (web) | `POST /account-deletion/confirm` · Bearer `deletion_token` | `{message}`; the account is gone, so the token can't be reused |

Both delete paths return **409** `{code: 'PAYMENT_PENDING'}` while a client is paying the photographer (try again in a few minutes). Admin accounts can't be deleted this way.

What is deleted (`helpers/accountDeletion.js`): name, emails, password, sessions, codes, face-search history and matches, the photographer's payout account, their uploads and face data, payer mobile numbers on orders. The user row stays with `status: 'deleted'` and no personal data, so orders and purchases remain as anonymised financial records. Media that clients have bought leaves its event at once but its files stay until those buyers' download period ends (then the expiry job purges them).
