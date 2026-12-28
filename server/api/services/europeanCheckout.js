const { createHmac } = require('node:crypto');
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');
const { normalizeAddress } = require('./shippingFulfillment');
const { validateInternationalAddress } = require('../config/shippo');

const COUNTRIES = new Set('AD AL AT BA BE BG CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS SE SI SK SM TR UA VA XK'.split(' '));
const SHIPPING = 10;
const TOTAL = 37;
const REGION = 'europe';

function badRequest(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function checkCart(cart, currency = 'USD') {
  if (!Array.isArray(cart) || cart.length !== 1 || cart[0].id !== 'nandi-book' ||
      cart[0].quantity !== 1 || cart[0].format !== 'physical' || cart[0].requiresShipping === false ||
      cart[0].choiceProductId || String(currency).toUpperCase() !== 'USD') {
    throw badRequest('European checkout is for one physical book in USD.');
  }
}

function checkAddress(input = {}) {
  const address = normalizeAddress(input);
  const country = String(address.country || '').toUpperCase();
  if (!COUNTRIES.has(country)) throw badRequest('Choose an eligible European destination, including the UK.');
  const result = { country };
  for (const field of ['name', 'email', 'phone', 'street1', 'street2', 'city', 'state', 'zip']) {
    result[field] = String(address[field] || (field === 'street2' ? address.apartment || '' : '')).trim();
  }
  if (!result.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email) || !result.street1 || !result.city || !result.zip) {
    throw badRequest('Name, email, street, city and postal code are required.');
  }
  const phone = parsePhoneNumberFromString(result.phone, { defaultCountry: country, extract: false });
  if (!phone?.isValid() || phone.ext) throw badRequest('Enter a valid phone number, including the country code if it is from another country.');
  result.phone = phone.number;
  if (JSON.stringify(result).length > 500) throw badRequest('Please shorten the shipping address.');
  return result;
}

async function validateEuropeanAddress(input) {
  const address = checkAddress(input);
  const { recommended_address: verified, analysis } = await validateInternationalAddress(address);
  const status = analysis?.validation_result?.value;
  if (status === 'valid') return address;
  if (status !== 'partially_valid' || verified?.confidence_result?.code !== 'postal_data_match') {
    throw badRequest('Shippo could not validate this shipping address. Check your street, city and postal code.');
  }
  if (verified.country_code !== address.country) throw badRequest('The validated address is in a different country.');
  return checkAddress({ ...address, street1: verified.address_line_1,
    street2: verified.address_line_2 || address.street2, city: verified.city_locality,
    state: verified.state_province || address.state, zip: verified.postal_code });
}

const addressHash = (address) => 'europe-' + createHmac('sha256', process.env.PAYPAL_CLIENT_SECRET).update(JSON.stringify(checkAddress(address))).digest('hex');

async function ensureEuropeanShipments(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS european_shipments (
    transaction_id TEXT PRIMARY KEY,
    order_id UUID NOT NULL UNIQUE REFERENCES orders(id),
    payment_provider TEXT NOT NULL,
    shipping_address JSONB NOT NULL,
    book_price_cents INTEGER NOT NULL CHECK (book_price_cents = 2700),
    shipping_cents INTEGER NOT NULL CHECK (shipping_cents = 1000),
    currency TEXT NOT NULL CHECK (currency = 'USD'),
    status TEXT NOT NULL DEFAULT 'awaiting_dispatch',
    admin_email_attempted_at TIMESTAMPTZ,
    customer_email_attempted_at TIMESTAMPTZ,
    admin_email_sent_at TIMESTAMPTZ,
    customer_email_sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}

async function preparePayPalCheckout(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS european_paypal_checkouts (
    transaction_id TEXT PRIMARY KEY,
    shipping_address JSONB NOT NULL,
    address_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}

async function getEuropeanPayPalCheckout(pool, transactionId) {
  const table = await pool.query("SELECT to_regclass('public.european_paypal_checkouts') AS checkout_table");
  if (!table.rows[0]?.checkout_table) return null;
  const result = await pool.query('SELECT * FROM european_paypal_checkouts WHERE transaction_id = $1', [transactionId]);
  return result.rows[0] || null;
}

async function saveEuropeanOrder(pool, transactionId, provider, address) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT * FROM european_shipments WHERE transaction_id = $1', [transactionId]);
    if (existing.rows.length) {
      await client.query('COMMIT');
      return existing.rows[0];
    }
    const order = await client.query('INSERT INTO orders (transaction_id, name, email, quantity) VALUES ($1, $2, $3, 1) RETURNING id', [transactionId, address.name, address.email]);
    const shipment = await client.query(`INSERT INTO european_shipments
      (transaction_id, order_id, payment_provider, shipping_address, book_price_cents, shipping_cents, currency)
      VALUES ($1, $2, $3, $4, 2700, 1000, 'USD') RETURNING *`, [transactionId, order.rows[0].id, provider, JSON.stringify(address)]);
    await client.query('COMMIT');
    return shipment.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

module.exports = { COUNTRIES, SHIPPING, TOTAL, REGION, checkCart, checkAddress, validateEuropeanAddress, addressHash, ensureEuropeanShipments, preparePayPalCheckout, getEuropeanPayPalCheckout, saveEuropeanOrder, badRequest };
