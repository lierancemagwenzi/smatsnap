const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

process.env.GOOGLE_CLIENT_IDS = 'ios-client.apps.googleusercontent.com, web-client.apps.googleusercontent.com';
const google = require('../helpers/google');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
google._setKeysForTest([{ ...publicKey.export({ format: 'jwk' }), kid: 'g1', alg: 'RS256', use: 'sig' }]);

const sign = (claims = {}, opts = {}) => jwt.sign(
    { sub: '1098765', email: 'Ann@Gmail.com', email_verified: true, given_name: 'Ann', family_name: 'Moyo', ...claims },
    opts.key || privateKey,
    { algorithm: 'RS256', keyid: 'g1', issuer: opts.iss || 'https://accounts.google.com', audience: opts.aud || 'web-client.apps.googleusercontent.com', expiresIn: '5m' },
);

test('accepts tokens for either client id and both Google issuers', async () => {
    const c = await google.verifyIdToken(sign());
    assert.deepEqual(c, { sub: '1098765', email: 'ann@gmail.com', emailVerified: true, name: 'Ann', lastname: 'Moyo' });
    await google.verifyIdToken(sign({}, { aud: 'ios-client.apps.googleusercontent.com', iss: 'accounts.google.com' }));
});

test('rejects wrong audience, issuer and signature', async () => {
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    for (const token of [sign({}, { aud: 'someone-else' }), sign({}, { iss: 'https://evil.example' }), sign({}, { key: other }), '']) {
        await assert.rejects(google.verifyIdToken(token), google.GoogleAuthError);
    }
});

test('refuses every token when no client id is configured', async () => {
    const saved = process.env.GOOGLE_CLIENT_IDS;
    process.env.GOOGLE_CLIENT_IDS = '';
    await assert.rejects(google.verifyIdToken(sign()), google.GoogleAuthError);
    process.env.GOOGLE_CLIENT_IDS = saved;
});
