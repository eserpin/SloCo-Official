import React, { useState } from 'react';
import axios from 'axios';
import NavBar from './NavBar';
import Footer from './Footer';
import { products } from '../assets/productInfo';

const book = products.find(product => product.id === 'nandi-book');

export default function Newsletter() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const subscribe = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const base = (process.env.REACT_APP_API_URL || '/').replace(/\/+$/, '');
      const response = await axios.post(base + '/api/newsletter', { email, optedIn: true });
      setSuccess(response.data.message);
      setEmail('');
    } catch (err) {
      setError(err.response?.data?.error || 'Signup is temporarily unavailable. Please try again.');
    } finally { setBusy(false); }
  };

  return <div>
    <NavBar />
    <main className="newsletter-page">
      <div className="newsletter-copy">
        <h1>Get Our Newsletter</h1>
        <p>Sign up for a weekly letter from Slow Comics where you will have access to:</p>
        <ul className="newsletter-benefits">
          <li>Exclusive artwork</li>
          <li>Sneak previews for upcoming projects</li>
          <li>Highlights of lesser-known Indie Comic creators</li>
          <li>A short piece on the Slow Life Philosophy</li>
        </ul>
        <p>Be the first to know about anything on the horizon for Slow Comics and our fanbase of 350,000 and counting!</p>
        <form onSubmit={subscribe} className="newsletter-form">
          <div className="newsletter-input-row">
            <input id="newsletter-email" name="email" type="email" aria-label="Email address" autoComplete="email" placeholder="you@example.com" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} />
            <button type="submit" className="confirm-button" disabled={busy}>{busy ? 'Subscribing…' : 'Subscribe'}</button>
          </div>
          <small>You can unsubscribe at any time.</small>
          {success && <p role="status">{success}</p>}
          {error && <p role="alert" className="error">{error}</p>}
        </form>
      </div>
      <img className="newsletter-book" src={book.images[0].url} alt={book.name} />
    </main>
    <Footer />
  </div>;
}
