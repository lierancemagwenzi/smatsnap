'use strict';
// Checks the Sign in with Apple key (APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY) without a real
// user: sends Apple a made-up authorization code signed with our key. "invalid_grant" means Apple
// accepted our key and only rejected the fake code, so the setup is right; "invalid_client" means
// the key, key id, team id or bundle id is wrong.   Usage: npm run apple:check
require('dotenv').config();
const apple = require('../helpers/apple');

(async () => {
    if (!apple.revocationConfigured()) {
        console.error('Not configured: set APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY in .env');
        process.exit(1);
    }
    let failed = false;
    for (const clientId of apple.clientIds()) {
        const r = await apple.probe(clientId);
        const ok = r.error === 'invalid_grant';
        if (!ok) failed = true;
        console.log(`${clientId}: ${ok ? 'OK — Apple accepted the key' : `FAILED — Apple said ${r.error || r.status}`}`);
    }
    process.exit(failed ? 1 : 0);
})().catch((e) => {
    console.error('Check failed:', e.message);
    process.exit(1);
});
