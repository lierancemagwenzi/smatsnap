const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const apple = require('../helpers/apple');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const kid = 'test-kid';
apple._setKeysForTest([{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }]);

const AUD = apple.clientIds()[0];
const sign = (claims, opts = {}) => jwt.sign(
    { sub: '001234.abc', email: 'Someone@Example.com', email_verified: 'true', ...claims },
    opts.key || privateKey,
    { algorithm: 'RS256', keyid: opts.kid || kid, issuer: opts.iss || 'https://appleid.apple.com', audience: opts.aud || AUD, ...('exp' in opts ? {} : { expiresIn: '5m' }) },
);

test('accepts a valid Apple identity token and normalises the email', async () => {
    const c = await apple.verifyIdentityToken(sign({ is_private_email: true }));
    assert.equal(c.sub, '001234.abc');
    assert.equal(c.email, 'someone@example.com');
    assert.equal(c.emailVerified, true);
    assert.equal(c.privateRelay, true);
    assert.equal(c.aud, AUD);
});

test('rejects wrong audience, issuer, expiry and signature', async () => {
    const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    for (const token of [
        sign({}, { aud: 'com.someone.else' }),
        sign({}, { iss: 'https://evil.example' }),
        sign({ exp: Math.floor(Date.now() / 1000) - 60 }, { exp: undefined }),
        sign({}, { key: other }),
    ]) {
        await assert.rejects(apple.verifyIdentityToken(token), apple.AppleAuthError);
    }
    await assert.rejects(apple.verifyIdentityToken(''), apple.AppleAuthError);
    await assert.rejects(apple.verifyIdentityToken('not.a.jwt'), apple.AppleAuthError);
});

test('revocation is skipped when no Apple key is configured', async () => {
    delete process.env.APPLE_TEAM_ID;
    assert.equal(apple.revocationConfigured(), false);
    assert.equal(await apple.storableRefreshToken('code', AUD), null);
    assert.equal(await apple.revoke('anything'), false);
});
