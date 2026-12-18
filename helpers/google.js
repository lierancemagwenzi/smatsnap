'use strict';
// Google sign-in: the app sends the ID token Google gave it; we check its signature against
// Google's public keys, the issuer, the audience (our OAuth client ids) and expiry. `sub` is the
// stable Google account id. Unlike Apple there is nothing to revoke on account deletion.
const jwks = require('./jwks');

const GoogleAuthError = jwks.IdTokenError;
const keys = jwks.provider({
    name: 'Google',
    keysUrl: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
});

/**
 * OAuth client ids whose ID tokens we accept (GOOGLE_CLIENT_IDS, comma-separated): the iOS client
 * (tokens from iPhones) and the Web client the app passes as serverClientId (tokens from Android).
 */
function clientIds() {
    return (process.env.GOOGLE_CLIENT_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
}

/** → { sub, email|null, emailVerified, name, lastname } or throws GoogleAuthError. */
async function verifyIdToken(idToken) {
    const audiences = clientIds();
    if (!audiences.length) throw new GoogleAuthError('Google sign-in is not configured (GOOGLE_CLIENT_IDS)');
    const claims = await keys.verify(idToken, audiences);
    return {
        sub: String(claims.sub),
        email: claims.email ? String(claims.email).trim().toLowerCase() : null,
        emailVerified: jwks.flag(claims.email_verified),
        name: claims.given_name || null,
        lastname: claims.family_name || null,
    };
}

module.exports = { GoogleAuthError, clientIds, verifyIdToken, _setKeysForTest: keys._setKeysForTest };
