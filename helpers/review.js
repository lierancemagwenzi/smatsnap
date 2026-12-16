// App-store review mode. Off unless configured:
//   REVIEW_OTP_EMAILS  comma-separated review accounts (client and photographer)
//   REVIEW_OTP_CODE    the 6-digit code those accounts always get (helpers/otp.js)
//   REVIEW_EVENT_CODE  code of the demo event owned by the review photographer
// In the demo event, review accounts' selfie searches return every live photo/video (reviewers'
// faces aren't in the photos), and the demo media never expires. Everyone else is unaffected.
// `npm run review:seed` fills in the review client's matches and a paid demo purchase.
const { Op } = require('sequelize');

const KEEP_DAYS = 7; // demo media always shows "expires in ~7 days"

function reviewEmails() {
    return String(process.env.REVIEW_OTP_EMAILS || '')
        .split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
}

/** A configured review account (never an admin). */
function isReviewAccount(u) {
    return !!u?.email && u.user_type !== 'admin' && reviewEmails().includes(String(u.email).toLowerCase());
}

/** The fixed review code for this account, or null. */
function codeFor(u) {
    const code = String(process.env.REVIEW_OTP_CODE || '').trim();
    return /^\d{6}$/.test(code) && isReviewAccount(u) ? code : null;
}

function eventCode() {
    return String(process.env.REVIEW_EVENT_CODE || '').trim().toUpperCase() || null;
}

/** The demo event row, or null when not configured / not found. */
async function demoEvent() {
    const code = eventCode();
    if (!code) return null;
    return require('../models').event.findOne({ where: { code } });
}

function isDemoEvent(event) {
    const code = eventCode();
    return !!code && !!event?.code && String(event.code).toUpperCase() === code;
}

/** Called by the expiry job before it runs: pushes the demo event's media expiry forward. */
async function keepDemoMediaAlive() {
    const event = await demoEvent();
    if (!event) return 0;
    const soon = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const [n] = await require('../models').media.update(
        { expires_at: new Date(Date.now() + KEEP_DAYS * 24 * 60 * 60 * 1000) },
        { where: { event_id: event.id, status: { [Op.notIn]: ['pending', 'deleted'] }, expires_at: { [Op.lt]: soon } } }
    );
    return n;
}

module.exports = { isReviewAccount, codeFor, demoEvent, isDemoEvent, keepDemoMediaAlive, KEEP_DAYS };
