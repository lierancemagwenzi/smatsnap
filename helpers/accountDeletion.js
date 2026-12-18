// Deletes an app account (client, guest or photographer) for the in-app "Delete account" button
// and the public web form. Admins are never deleted this way.
//
// What goes: login and profile (name, emails, password, tokens, OTP), face-search history and
// matches, the photographer's payout account (gateway credentials), their uploads and face data.
// What stays, anonymised (tied to an id with no personal data): orders and purchases, kept as
// financial records (privacy policy: six years). Media that clients have bought stays only until
// those buyers' download period ends; it leaves the event now and the expiry job purges it.
const { Op } = require('sequelize');
const models = require('../models');
const faces = require('./faces');
const mediaProcessor = require('./mediaProcessor');
const { activePurchaseMediaIds } = require('./paymentTracker');

class DeletionBlocked extends Error {
    constructor(message, code) {
        super(message);
        this.code = code;
        this.status = 409;
    }
}

/** Whether this user may delete their account here (not an admin, not already deleted). */
function deletable(u) {
    return !!u && u.user_type !== 'admin' && u.status !== 'deleted';
}

async function deleteCreatorData(u) {
    // Payments are checked through the photographer's payout account, so wait for in-flight ones.
    const paying = await models.order.count({ where: { creator_id: u.id, status: 'PENDING' } });
    if (paying) {
        throw new DeletionBlocked('A client is paying you right now. Try again in a few minutes.', 'PAYMENT_PENDING');
    }

    const items = await models.media.findAll({ where: { creator_id: u.id, status: { [Op.ne]: 'deleted' } } });
    const owed = await activePurchaseMediaIds(items.map((m) => m.id));
    const remove = items.filter((m) => !owed.has(m.id));
    const keep = items.filter((m) => owed.has(m.id));
    if (remove.length) {
        await mediaProcessor.purge(remove);
        await models.media.update(
            { status: 'deleted', upload_id: null, face_count: 0 },
            { where: { id: remove.map((m) => m.id) } }
        );
    }
    if (keep.length) {
        await faces.removeMedia(keep.map((m) => m.id));
        await models.media.update(
            { face_count: 0, expires_at: new Date() },
            { where: { id: keep.map((m) => m.id) } }
        );
    }
    await models.event_photographer.destroy({ where: { creator_id: u.id } });
    await models.payout_account.destroy({ where: { user_id: u.id } });
    return { media_deleted: remove.length, media_kept_for_buyers: keep.length };
}

async function deleteAccount(u) {
    if (!deletable(u)) throw new DeletionBlocked('This account can’t be deleted here.', 'NOT_DELETABLE');

    const summary = u.user_type === 'creator' ? await deleteCreatorData(u) : {};
    await models.client_match.destroy({ where: { client_id: u.id } });
    await models.client_event.destroy({ where: { client_id: u.id } });
    await models.order.update({ payer_mobile: null }, { where: { client_id: u.id } });

    // Sign in with Apple: revoke our Apple token (App Store rule); never blocks the deletion.
    if (u.apple_refresh_token) await require('./apple').revoke(u.apple_refresh_token);

    await u.update({
        name: 'Deleted',
        lastname: 'user',
        email: null,
        contact_email: null,
        apple_sub: null,
        apple_refresh_token: null,
        google_sub: null,
        password: null,
        status: 'deleted',
        otp_hash: null,
        otp_purpose: null,
        otp_expires_at: null,
        otp_attempts: 0,
        otp_sent_at: null,
        refresh_token_hash: null,
        face_consent_at: null,
    });
    console.log(`[account] deleted user ${u.id} (${u.user_type})`, summary);
    return summary;
}

module.exports = { deleteAccount, deletable, DeletionBlocked };
