const express = require('express');
const { subscribeNewsletter } = require('../services/newsletter');
const router = express.Router();

router.post('/', async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (req.body.optedIn !== true || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address to subscribe.' });
  }
  // A staging signup must never add a synthetic address to the live newsletter.
  if (process.env.APP_ENV === 'staging' && process.env.KIT_NEWSLETTER_TEST_MODE !== 'true') {
    return res.status(503).json({ error: 'Newsletter signup is unavailable in this test environment.' });
  }
  try {
    if (!await subscribeNewsletter(email)) return res.status(503).json({ error: 'Signup could not be confirmed. Please try again later.' });
    res.json({ message: 'Thanks for signing up! Check your inbox for the confirmation email.' });
  } catch {
    res.status(503).json({ error: 'Signup could not be confirmed. Please try again later.' });
  }
});
module.exports = router;
