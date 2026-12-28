const europe = require('./europeanCheckout');

async function paypalRequest(path, body) {
  const { PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, APP_ENV, PAYPAL_ENV } = process.env;
  if (!PAYPAL_CLIENT_ID || !PAYPAL_CLIENT_SECRET) throw new Error('PayPal server credentials are unavailable.');
  const sandbox = APP_ENV === 'staging' || PAYPAL_ENV === 'sandbox';
  const base = sandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';
  const auth = await fetch(base + '/v1/oauth2/token', {
    method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(PAYPAL_CLIENT_ID + ':' + PAYPAL_CLIENT_SECRET).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials', signal: AbortSignal.timeout(8000),
  });
  if (!auth.ok) throw new Error('PayPal authentication failed.');
  const { access_token } = await auth.json();
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('PayPal request failed.');
  return response.json();
}

const getPayPalOrder = (id) => paypalRequest('/v2/checkout/orders/' + encodeURIComponent(id));

async function createEuropeanPayPalOrder(address, destination) {
  return paypalRequest('/v2/checkout/orders', {
    intent: 'CAPTURE',
    purchase_units: [{ custom_id: europe.addressHash(address), amount: { currency_code: 'USD', value: '37.00' },
      shipping: { name: { full_name: destination.name }, address: {
        address_line_1: destination.street1, ...(destination.street2 && { address_line_2: destination.street2 }),
        admin_area_2: destination.city, ...(destination.state && { admin_area_1: destination.state }),
        postal_code: destination.zip, country_code: destination.country,
      } } }],
    payment_source: { paypal: { experience_context: { shipping_preference: 'SET_PROVIDED_ADDRESS' } } },
  });
}

function verifyEuropeanPayPalOrder(order, expectedHash) {
  const unit = order.purchase_units?.[0];
  const captures = unit?.payments?.captures;
  if (order.status !== 'COMPLETED' || order.purchase_units?.length !== 1 ||
      unit?.custom_id !== expectedHash || captures?.length !== 1 ||
      captures[0].status !== 'COMPLETED' || captures[0].amount?.currency_code !== 'USD' ||
      Number(captures[0].amount?.value) !== europe.TOTAL) {
    throw europe.badRequest('PayPal payment could not be verified for this European order.');
  }
}

module.exports = { getPayPalOrder, createEuropeanPayPalOrder, verifyEuropeanPayPalOrder };
