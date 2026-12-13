const express = require('express');
const db = require('../db');
const { authMiddleware } = require('../auth');

const router = express.Router();

// Stripe is optional: server starts even without keys (payments disabled).
let stripe = null;
try {
  if (process.env.STRIPE_SECRET_KEY) {
    stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  }
} catch (e) {
  console.warn('[payment] stripe module not installed:', e.message);
}

function isConfigured() {
  return !!stripe;
}

// Price map: packageId -> { mode, amount (cents), name, grant }
// Kept in sync with js/data/shop.js. Amounts in USD cents.
const PRICE_MAP = {
  // Gem packages
  starter: { mode: 'payment', amount: 99,   name: 'Starter Pack',         grant: { gems: 500, energy: 5000, mana: 50 } },
  medium:  { mode: 'payment', amount: 199,  name: 'Medium Pack',          grant: { gems: 1200, energy: 15000, mana: 150, crystals: 3 } },
  large:   { mode: 'payment', amount: 499,  name: 'Large Pack',           grant: { gems: 3000, energy: 50000, mana: 500, crystals: 10, guardian: 1 } },
  mega:    { mode: 'payment', amount: 999,  name: 'Mega Pack',            grant: { gems: 7500, energy: 250000, mana: 2500, crystals: 30, guardian: 2 } },
  ultimate:{ mode: 'payment', amount: 1999, name: 'Ultimate Pack',        grant: { gems: 10000, energy: 1000000, mana: 10000, crystals: 120, guardian: 6, guaranteedLegendary: 1 } },
  // Mini-game packs
  extra_spins_3:   { mode: 'payment', amount: 99,  name: '3 Extra Spins',     grant: { spins: 3, gems: 25 } },
  extra_spins_10:  { mode: 'payment', amount: 299, name: '10 Extra Spins',    grant: { spins: 10, gems: 150, energy: 5000 } },
  // VIP subscription
  vip: { mode: 'subscription', amount: 499, name: 'VIP Membership (30 days)', grant: { vip: true } },
};

// POST /api/payment/checkout  { packageId }  (auth required)
router.post('/checkout', authMiddleware, async (req, res) => {
  if (!isConfigured()) {
    return res.status(503).json({ error: 'Payments not configured', configured: false });
  }
  const { packageId } = req.body || {};
  const item = PRICE_MAP[packageId];
  if (!item) return res.status(400).json({ error: 'Unknown package' });

  try {
    const successUrl = process.env.PAYMENT_SUCCESS_URL || 'https://alinutzu.github.io/Timebound/?payment=success&session_id={CHECKOUT_SESSION_ID}';
    const cancelUrl  = process.env.PAYMENT_CANCEL_URL  || 'https://alinutzu.github.io/Timebound/?payment=cancel';

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: item.mode,
      line_items: [{
        price_data: {
          currency: 'usd',
          product_data: { name: item.name },
          unit_amount: item.amount,
          ...(item.mode === 'subscription' ? { recurring: { interval: 'month' } } : {}),
        },
        quantity: 1,
      }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      client_reference_id: String(req.user.id),
      metadata: { userId: String(req.user.id), packageId },
    });

    res.json({ sessionId: session.id, url: session.url });
  } catch (err) {
    console.error('[payment] checkout error:', err.message);
    res.status(500).json({ error: 'Checkout failed' });
  }
});

// POST /api/payment/webhook  (raw body, Stripe signature)
router.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  if (!isConfigured()) return res.status(503).send('not configured');

  const sig = req.headers['stripe-signature'];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, secret);
  } catch (err) {
    console.error('[payment] webhook sig error:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const userId = parseInt(session.client_reference_id || session.metadata?.userId, 10);
    const packageId = session.metadata?.packageId;
    if (userId && packageId && PRICE_MAP[packageId]) {
      grantPackage(userId, packageId, session.id);
    }
  }

  res.json({ received: true });
});

function grantPackage(userId, packageId, sessionId) {
  // Idempotency: skip if session already recorded
  try {
    const existing = db.prepare('SELECT id FROM purchases WHERE stripe_session = ?').get(sessionId);
    if (existing) return;
  } catch (e) { /* table may not exist yet */ }

  const item = PRICE_MAP[packageId];
  if (!item) return;

  // Record purchase
  try {
    db.prepare(`INSERT INTO purchases (user_id, package_id, amount_cents, stripe_session, created_at)
                VALUES (?, ?, ?, ?, ?)`).run(userId, packageId, item.amount, sessionId, Date.now());
  } catch (e) {
    console.error('[payment] record purchase failed:', e.message);
  }

  // Grant gems / resources
  const g = item.grant || {};
  try {
    if (g.gems) db.prepare('UPDATE users SET gems = gems + ? WHERE id = ?').run(g.gems, userId);
    if (g.energy) db.prepare('UPDATE users SET energy = energy + ? WHERE id = ?').run(g.energy, userId);
    if (g.vip) {
      const until = Date.now() + 30 * 24 * 60 * 60 * 1000;
      db.prepare('UPDATE users SET vip_until = ? WHERE id = ?').run(until, userId);
    }
  } catch (e) {
    console.error('[payment] grant failed:', e.message);
  }
}

// GET /api/payment/verify?session_id=...  (auth required) — idempotent grant fallback
router.get('/verify', authMiddleware, async (req, res) => {
  if (!isConfigured()) return res.status(503).json({ error: 'not configured' });
  const sessionId = req.query.session_id;
  if (!sessionId) return res.status(400).json({ error: 'missing session_id' });
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== 'paid' && session.status !== 'complete') {
      return res.json({ ok: false, status: session.status });
    }
    const userId = parseInt(session.client_reference_id || session.metadata?.userId, 10);
    if (userId !== req.user.id) return res.status(403).json({ error: 'not owner' });
    const packageId = session.metadata?.packageId;
    grantPackage(userId, packageId, sessionId);
    res.json({ ok: true, packageId });
  } catch (err) {
    console.error('[payment] verify error:', err.message);
    res.status(500).json({ error: 'verify failed' });
  }
});

// GET /api/payment/status  (auth required) — for frontend to know if payments enabled
router.get('/status', authMiddleware, (req, res) => {
  res.json({ configured: isConfigured() });
});

module.exports = router;
module.exports.PRICE_MAP = PRICE_MAP;
module.exports.grantPackage = grantPackage;
module.exports.isConfigured = isConfigured;
