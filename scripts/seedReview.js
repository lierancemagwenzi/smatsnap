// Prepares the app-store review demo (see helpers/review.js). Safe to re-run.
//   npm run review:seed [-- --purchases 3]
// Needs REVIEW_OTP_EMAILS and REVIEW_EVENT_CODE, the review accounts already signed up, and the
// demo event's photos uploaded (and processed) by the review photographer.
// For every review *client* account it:
//   - adds the demo event to "Your events" with every live photo/video as a match,
//   - creates one paid order (reference REVIEW-…, no money moves) for the first N photos, so
//     Purchases shows full-quality downloads, valid for a year (re-running extends it).
// It also pushes the demo media's expiry forward (the expiry job keeps doing that).
require('dotenv').config();
const crypto = require('crypto');
const models = require('../models');
const review = require('../helpers/review');
const pricing = require('../helpers/pricing');
const common = require('../helpers/payments/common');

function arg(name, fallback) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : fallback;
}

const DOWNLOAD_DAYS = 365;

async function seedClient(client, event, media, memberships, purchaseCount) {
    const { client_event, client_match, order, order_item, purchase, payout_account, sequelize } = models;
    const ids = media.map((m) => m.id);

    await sequelize.transaction(async (transaction) => {
        const [row] = await client_event.findOrCreate({ where: { client_id: client.id, event_id: event.id }, transaction });
        await row.update({ last_searched_at: new Date() }, { transaction });
        const existing = new Set((await client_match.findAll({
            attributes: ['media_id'], where: { client_id: client.id, media_id: ids }, raw: true, transaction,
        })).map((r) => r.media_id));
        for (const m of media.filter((x) => !existing.has(x.id))) {
            await client_match.create({
                client_id: client.id, event_id: event.id, media_id: m.id, similarity: 99, times: [], hidden: false,
            }, { transaction });
        }
        await client_match.update({ hidden: false }, { where: { client_id: client.id, media_id: ids }, transaction });
    });

    const photos = media.filter((m) => m.type !== 'video').slice(0, purchaseCount);
    if (!photos.length) return { matches: media.length, purchased: 0 };
    const downloadUntil = new Date(Date.now() + DOWNLOAD_DAYS * 24 * 60 * 60 * 1000);

    const owned = await purchase.findAll({ where: { client_id: client.id, media_id: photos.map((p) => p.id) } });
    if (owned.length === photos.length) {
        await purchase.update({ download_until: downloadUntil }, { where: { id: owned.map((p) => p.id) } });
        return { matches: media.length, purchased: owned.length, renewed: true };
    }

    // One order per photographer, as at checkout.
    const byCreator = new Map();
    photos.forEach((p) => byCreator.set(p.creator_id, [...(byCreator.get(p.creator_id) || []), p]));
    let purchased = 0;
    for (const [creatorId, items] of byCreator) {
        const membership = memberships.find((m) => m.creator_id === creatorId) || { price: 0, currency: pricing.CURRENCY };
        const prices = items.map((m) => pricing.effectivePrice(m.price, membership.price));
        const subtotal = common.round2(prices.reduce((s, x) => s + x, 0));
        const fee = common.fee(subtotal);
        const account = await payout_account.findOne({ where: { user_id: creatorId } });
        const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
        await sequelize.transaction(async (transaction) => {
            const o = await order.create({
                reference: `REVIEW-${stamp}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
                client_id: client.id, creator_id: creatorId, event_id: event.id,
                provider: account?.provider || 'smatpay',
                wallet: 'Demo',
                currency: membership.currency || pricing.CURRENCY,
                subtotal, fee, total: common.round2(subtotal + fee),
                status: 'PAID', provider_status: 'REVIEW_DEMO', paid_at: new Date(), last_checked_at: new Date(),
            }, { transaction });
            for (const [i, m] of items.entries()) {
                await order_item.create({ order_id: o.id, media_id: m.id, price: prices[i] }, { transaction });
                const [p, created] = await purchase.findOrCreate({
                    where: { client_id: client.id, media_id: m.id },
                    defaults: { order_id: o.id, download_until: downloadUntil }, transaction,
                });
                if (!created) await p.update({ order_id: o.id, download_until: downloadUntil }, { transaction });
                purchased += 1;
            }
        });
    }
    return { matches: media.length, purchased };
}

(async () => {
    const purchaseCount = Math.max(0, Number(arg('purchases', 3)) || 0);
    const event = await review.demoEvent();
    if (!event) {
        console.error('Set REVIEW_EVENT_CODE to the demo event\'s code (and make sure the event exists).');
        process.exit(1);
    }
    await review.keepDemoMediaAlive();

    const { Op } = require('sequelize');
    const media = await models.media.findAll({
        where: { event_id: event.id, status: 'ready', expires_at: { [Op.gt]: new Date() } },
        order: [['id', 'ASC']],
    });
    if (!media.length) {
        console.error(`"${event.name}" has no ready photos yet. Upload them as the review photographer, wait for processing, then re-run.`);
        process.exit(1);
    }
    const memberships = await models.event_photographer.findAll({ where: { event_id: event.id }, raw: true });

    const accounts = (await models.user.findAll({ where: { status: 'active', user_type: ['client', 'creator'] } }))
        .filter((u) => review.isReviewAccount(u));
    const clients = accounts.filter((u) => u.user_type === 'client' && !u.is_guest);
    const creators = accounts.filter((u) => u.user_type === 'creator');
    console.log(`Demo event: "${event.name}" (code ${event.code}), ${media.length} live item(s).`);
    console.log(`Review photographers: ${creators.map((u) => u.email).join(', ') || 'none signed up yet'}`);
    if (!creators.some((c) => memberships.some((m) => m.creator_id === c.id))) {
        console.warn('Warning: no review photographer is a member of the demo event.');
    }
    if (!clients.length) {
        console.error('No review client accounts found. Sign up with an email from REVIEW_OTP_EMAILS first.');
        process.exit(1);
    }
    for (const c of clients) {
        const r = await seedClient(c, event, media, memberships, purchaseCount);
        console.log(`${c.email}: ${r.matches} match(es), ${r.purchased} purchased${r.renewed ? ' (download period renewed)' : ''}.`);
    }
    process.exit(0);
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
