'use strict';
// Verifies ID tokens (JWTs) signed by an identity provider that publishes its public keys as a JWKS
// (Apple, Google). Keys are cached for an hour and refetched once when an unknown key id shows up
// (the provider rotated its keys).
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const TTL_MS = 60 * 60 * 1000;

class IdTokenError extends Error {}

function provider({ name, keysUrl, issuers }) {
    let cache = { at: 0, keys: [] };

    async function keys(force = false) {
        if (!force && cache.keys.length && Date.now() - cache.at < TTL_MS) return cache.keys;
        const res = await fetch(keysUrl);
        if (!res.ok) throw new Error(`${name} keys request failed (${res.status})`);
        const body = await res.json();
        cache = { at: Date.now(), keys: body.keys || [] };
        return cache.keys;
    }

    async function publicKeyFor(kid) {
        let jwk = (await keys()).find((k) => k.kid === kid);
        if (!jwk) jwk = (await keys(true)).find((k) => k.kid === kid);
        if (!jwk) throw new IdTokenError(`Unknown ${name} signing key`);
        return crypto.createPublicKey({ key: jwk, format: 'jwk' });
    }

    /** Verified claims, or throws IdTokenError. `audiences`: our client ids. */
    async function verify(token, audiences) {
        if (typeof token !== 'string' || !token) throw new IdTokenError(`Missing ${name} token`);
        const decoded = jwt.decode(token, { complete: true });
        if (!decoded || !decoded.header || !decoded.header.kid) throw new IdTokenError(`Malformed ${name} token`);
        const key = await publicKeyFor(decoded.header.kid);
        let claims;
        try {
            claims = jwt.verify(token, key, { algorithms: ['RS256'], issuer: issuers, audience: audiences });
        } catch (e) {
            throw new IdTokenError(`${name} token rejected: ${e.message}`);
        }
        if (!claims.sub) throw new IdTokenError(`${name} token has no subject`);
        return claims;
    }

    return { verify, _setKeysForTest: (k) => { cache = { at: Date.now(), keys: k }; } };
}

const flag = (v) => v === true || v === 'true';

module.exports = { IdTokenError, provider, flag };
