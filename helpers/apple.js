'use strict';
// Sign in with Apple.
//
// verifyIdentityToken: the app sends the identity token Apple gave it; we check its signature
// against Apple's public keys (JWKS), the issuer, the audience (our bundle id) and expiry. `sub` is
// the stable Apple user id for this app; `email` is real or a private relay address.
//
// Token revocation (App Store rule for account deletion): when APPLE_TEAM_ID, APPLE_KEY_ID and
// APPLE_PRIVATE_KEY are set, the app's one-time authorization code is exchanged for an Apple
// refresh token (stored encrypted), which deleteAccount revokes. Without them sign-in still works;
// revocation is skipped.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const cryptoHelper = require('./cryptoHelper');

const ISSUER = 'https://appleid.apple.com';
const KEYS_URL = `${ISSUER}/auth/keys`;
const KEYS_TTL_MS = 60 * 60 * 1000;

class AppleAuthError extends Error {}

/** Bundle ids (and web Services IDs) whose tokens we accept. */
function clientIds() {
    return (process.env.APPLE_CLIENT_IDS || 'com.smatechgroup.mediaspace')
        .split(',').map((s) => s.trim()).filter(Boolean);
}

let keyCache = { at: 0, keys: [] };

async function appleKeys(force = false) {
    if (!force && keyCache.keys.length && Date.now() - keyCache.at < KEYS_TTL_MS) return keyCache.keys;
    const res = await fetch(KEYS_URL);
    if (!res.ok) throw new Error(`Apple keys request failed (${res.status})`);
    const { keys } = await res.json();
    keyCache = { at: Date.now(), keys: keys || [] };
    return keyCache.keys;
}

async function publicKeyFor(kid) {
    let jwk = (await appleKeys()).find((k) => k.kid === kid);
    if (!jwk) jwk = (await appleKeys(true)).find((k) => k.kid === kid); // Apple rotated its keys
    if (!jwk) throw new AppleAuthError('Unknown Apple signing key');
    return crypto.createPublicKey({ key: jwk, format: 'jwk' });
}

/** → { sub, email|null, emailVerified, privateRelay, aud } or throws AppleAuthError. */
async function verifyIdentityToken(identityToken) {
    if (typeof identityToken !== 'string' || !identityToken) throw new AppleAuthError('Missing Apple identity token');
    const decoded = jwt.decode(identityToken, { complete: true });
    if (!decoded || !decoded.header || !decoded.header.kid) throw new AppleAuthError('Malformed Apple identity token');

    const key = await publicKeyFor(decoded.header.kid);
    let claims;
    try {
        claims = jwt.verify(identityToken, key, { algorithms: ['RS256'], issuer: ISSUER, audience: clientIds() });
    } catch (e) {
        throw new AppleAuthError(`Apple identity token rejected: ${e.message}`);
    }
    if (!claims.sub) throw new AppleAuthError('Apple identity token has no subject');
    const flag = (v) => v === true || v === 'true';
    return {
        sub: String(claims.sub),
        email: claims.email ? String(claims.email).trim().toLowerCase() : null,
        emailVerified: flag(claims.email_verified),
        privateRelay: flag(claims.is_private_email),
        aud: Array.isArray(claims.aud) ? claims.aud[0] : claims.aud,
    };
}

// ---- token exchange + revocation (needs a Sign in with Apple key from the developer account) ----

function revocationConfigured() {
    return !!(process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY);
}

/** Short-lived ES256 client secret Apple wants on /auth/token and /auth/revoke. */
function clientSecret(clientId) {
    const pem = process.env.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n');
    return jwt.sign({}, pem, {
        algorithm: 'ES256',
        keyid: process.env.APPLE_KEY_ID,
        issuer: process.env.APPLE_TEAM_ID,
        audience: ISSUER,
        subject: clientId,
        expiresIn: '5m',
    });
}

async function appleForm(path, clientId, fields) {
    const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret(clientId), ...fields });
    const res = await fetch(`${ISSUER}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Apple ${path} failed (${res.status}): ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : {};
}

/**
 * Exchanges the app's one-time authorization code for a refresh token and returns it encrypted
 * for storage ("clientId|token"), or null when not configured or Apple refuses (sign-in goes on).
 */
async function storableRefreshToken(authorizationCode, clientId) {
    if (!authorizationCode || !revocationConfigured()) return null;
    try {
        const out = await appleForm('/auth/token', clientId, { code: authorizationCode, grant_type: 'authorization_code' });
        return out.refresh_token ? cryptoHelper.encrypt(`${clientId}|${out.refresh_token}`) : null;
    } catch (e) {
        console.error('Apple token exchange failed:', e.message);
        return null;
    }
}

/** Revokes a stored refresh token (account deletion). Never throws: deletion must not hang on Apple. */
async function revoke(stored) {
    if (!stored || !revocationConfigured()) return false;
    try {
        const plain = cryptoHelper.decrypt(stored);
        const cut = plain.indexOf('|');
        const clientId = plain.slice(0, cut);
        await appleForm('/auth/revoke', clientId, { token: plain.slice(cut + 1), token_type_hint: 'refresh_token' });
        return true;
    } catch (e) {
        console.error('Apple token revoke failed:', e.message);
        return false;
    }
}

/** scripts/appleCheck.js: a token request with a made-up code → Apple's error ("invalid_grant" = key OK). */
async function probe(clientId) {
    const body = new URLSearchParams({
        client_id: clientId, client_secret: clientSecret(clientId),
        code: 'not-a-real-code', grant_type: 'authorization_code',
    });
    const res = await fetch(`${ISSUER}/auth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
    });
    const out = await res.json().catch(() => ({}));
    return { status: res.status, error: out.error };
}

module.exports = {
    AppleAuthError,
    probe,
    clientIds,
    verifyIdentityToken,
    revocationConfigured,
    storableRefreshToken,
    revoke,
    _setKeysForTest: (keys) => { keyCache = { at: Date.now(), keys }; },
};
