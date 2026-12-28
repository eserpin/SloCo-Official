const Shippo = require('shippo').Shippo;

const shippo = new Shippo({
  apiKeyHeader: process.env.SHIPPO_TOKEN, // Your Shippo API Token from environment variables
  shippoApiVersion: '2018-02-08', // Use the appropriate Shippo API version
});

// Default address for shipments
const addressFrom = {
  name: 'Slow Comics',
  street1: '65 Honeck Street',
  street3: '',
  city: 'Englewood',
  state: 'NJ',
  zip: '07631',
  country: 'US',
  phone: '+1 646 851 3908',
  email: 'slow.comics.publishing@gmail.com',
  isResidential: false,
};

async function validateInternationalAddress(address) {
  const params = new URLSearchParams({ address_line_1: address.street1, city_locality: address.city,
    postal_code: address.zip, country_code: address.country });
  if (address.street2) params.set('address_line_2', address.street2);
  if (address.state) params.set('state_province', address.state);
  const response = await fetch(`https://api.goshippo.com/v2/addresses/validate?${params}`, {
    headers: { Authorization: `ShippoToken ${process.env.SHIPPO_TOKEN}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Object.assign(new Error('Shippo address validation is unavailable.'), { statusCode: 502 });
  return response.json();
}

module.exports = { shippo, addressFrom, validateInternationalAddress };
