const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkAddress, addressHash, COUNTRIES } = require('./europeanCheckout');
const { verifyEuropeanPayPalOrder } = require('./europeanPayPal');
const fs = require('node:fs');
const path = require('node:path');

const recipient = { name: 'Test Reader', email: 'reader@example.test', country: 'DE', phone: '+493012345678', street1: 'Teststraße 1', city: 'Berlin', zip: '10115' };
test('frontend and server share the European country policy', () => {
  const client = fs.readFileSync(path.resolve(__dirname, '../../../client/src/assets/europeanCountries.js'), 'utf8');
  assert.deepEqual(new Set(client.match(/'([A-Z ]+)'/)[1].split(' ')), COUNTRIES);
  assert.ok(COUNTRIES.has('GB'));
  assert.throws(() => checkAddress({ ...recipient, country: 'US' }), /European/);
});

test('European checkout normalizes local numbers and accepts international numbers with their country code', () => {
  assert.equal(checkAddress({ ...recipient, phone: '030 12345678' }).phone, '+493012345678');
  assert.equal(checkAddress({ ...recipient, phone: '+44 (20) 7923 1234' }).phone, '+442079231234');
  assert.throws(() => checkAddress({ ...recipient, phone: '+49 00000000000' }), /valid phone number/);
});

test('PayPal European fulfillment requires an exact captured payment bound to the address', () => {
  const previous = process.env.PAYPAL_CLIENT_SECRET;
  process.env.PAYPAL_CLIENT_SECRET = 'mock-secret';
  try {
    const order = { status: 'COMPLETED', purchase_units: [{ custom_id: addressHash(recipient),
      payments: { captures: [{ status: 'COMPLETED', amount: { currency_code: 'USD', value: '37.00' } }] } }] };
    assert.doesNotThrow(() => verifyEuropeanPayPalOrder(order, addressHash(recipient)));
    assert.throws(() => verifyEuropeanPayPalOrder(order, addressHash({ ...recipient, zip: '10116' })), /verified/);
    order.purchase_units[0].payments.captures[0].amount.value = '27.00';
    assert.throws(() => verifyEuropeanPayPalOrder(order, addressHash(recipient)), /verified/);
  } finally {
    if (previous === undefined) delete process.env.PAYPAL_CLIENT_SECRET;
    else process.env.PAYPAL_CLIENT_SECRET = previous;
  }
});
