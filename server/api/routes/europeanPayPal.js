const express = require('express');
const pool = require('../config/db');
const europe = require('../services/europeanCheckout');
const { createEuropeanPayPalOrder } = require('../services/europeanPayPal');
const router = express.Router();

router.post('/', async (req, res) => {
  try {
    europe.checkCart(req.body.cartItems, req.body.currency);
    const address = europe.checkAddress(req.body.address);
    const destination = await europe.validateEuropeanAddress(address);
    await europe.ensureEuropeanShipments(pool);
    await europe.preparePayPalCheckout(pool);
    const order = await createEuropeanPayPalOrder(address, destination);
    if (!order.id) throw new Error('PayPal did not return an order.');
    await pool.query('INSERT INTO european_paypal_checkouts (transaction_id, shipping_address, address_hash) VALUES ($1, $2, $3)',
      [order.id, JSON.stringify(destination), europe.addressHash(address)]);
    res.json({ id: order.id });
  } catch (error) {
    res.status(error.statusCode || 502).json({ error: error.statusCode === 400 ? error.message : 'Could not start PayPal checkout.' });
  }
});
module.exports = router;
