const pool = require('../config/db');
const getStripe = require('../config/stripe');
const transporter = require('../config/mailer');
const { acquireOrderProcessingLock } = require('../services/orderProcessingLock');
const { recordNewsletterConsent } = require('../services/newsletter');
const { buildEuropeanOrderEmail, getEmailLogoAttachment } = require('../services/emailTemplates');
const europe = require('../services/europeanCheckout');
const { getPayPalOrder, verifyEuropeanPayPalOrder } = require('../services/europeanPayPal');

async function placeEuropeanOrder(req, res) {
  const { transactionId, paymentProvider, cartItems, total, shippingPrice, orderNote } = req.body;
  let release;
  let shipment;
  try {
    europe.checkCart(cartItems);
    if (!transactionId || Number(total) !== europe.TOTAL || Number(shippingPrice) !== europe.SHIPPING || orderNote?.trim()) throw europe.badRequest('Invalid European order.');
    let address;
    const provider = transactionId.startsWith('pi_') ? 'stripe' : 'paypal';
    if (paymentProvider !== provider) throw europe.badRequest('Invalid payment provider.');
    if (provider === 'stripe') {
      const intent = await getStripe().paymentIntents.retrieve(transactionId);
      if (intent.status !== 'succeeded' || intent.amount_received !== 3700 || intent.currency !== 'usd' ||
          intent.metadata?.checkoutRegion !== europe.REGION || intent.metadata?.lineItems !== 'nandi-book:1') {
        throw europe.badRequest('Stripe payment could not be verified for this European order.');
      }
      address = europe.checkAddress(JSON.parse(intent.metadata.address));
    } else {
      const checkout = await europe.getEuropeanPayPalCheckout(pool, transactionId);
      if (!checkout) throw europe.badRequest('European PayPal checkout was not found.');
      verifyEuropeanPayPalOrder(await getPayPalOrder(transactionId), checkout.address_hash);
      address = europe.checkAddress(checkout.shipping_address);
    }
    await europe.ensureEuropeanShipments(pool);
    release = await acquireOrderProcessingLock({ pool, transactionId });
    if (!release) return res.status(409).json({ error: 'This order is already being processed.' });
    shipment = await europe.saveEuropeanOrder(pool, transactionId, provider, address);
    address = shipment.shipping_address;
    await recordNewsletterConsent({ optedIn: req.body.newsletterOptIn, email: address.email, name: address.name, transactionId, source: 'physical' });
    let emailNeedsReview = false;
    for (const admin of [true, false]) {
      const sentField = admin ? 'admin_email_sent_at' : 'customer_email_sent_at';
      const attemptedField = admin ? 'admin_email_attempted_at' : 'customer_email_attempted_at';
      if (shipment[sentField]) continue;
      if (shipment[attemptedField]) { emailNeedsReview = true; continue; }
      try {
        const email = buildEuropeanOrderEmail({ address, transactionId, admin });
        await pool.query(`UPDATE european_shipments SET ${attemptedField} = NOW() WHERE transaction_id = $1`, [transactionId]);
        await transporter.sendMail({ from: process.env.GMAIL_USER, to: admin ? 'slow.comics.publishing@gmail.com' : address.email,
          subject: admin ? 'European DHL order – ' + transactionId : 'Order Confirmation: "Nandi and the Castle in the Sea"',
          ...email, attachments: [getEmailLogoAttachment()] });
        await pool.query(`UPDATE european_shipments SET ${sentField} = NOW() WHERE transaction_id = $1`, [transactionId]);
      } catch (error) {
        console.error('European order email requires review:', transactionId, sentField);
        emailNeedsReview = true;
      }
    }
    if (emailNeedsReview) return res.status(202).json({ error: 'Order recorded. Email delivery needs review.', orderRecorded: true, orderId: shipment.order_id });
    return res.json({ message: 'European order recorded.', fulfillmentStatus: 'awaiting_dispatch', orderId: shipment.order_id });
  } catch (error) {
    console.error('European order failed:', error.code || error.name);
    return res.status(shipment ? 202 : error.statusCode || 500).json({ error: shipment ? 'Order recorded. Email delivery needs review.' : error.statusCode === 400 ? error.message : 'Could not complete European order.', ...(shipment && { orderRecorded: true }) });
  } finally { if (release) await release().catch(() => console.error('European order lock release failed')); }
}

module.exports = placeEuropeanOrder;
