import { makeGenericProvider } from './generic.js';

// Krungsri (BAY): QR Transaction Initiation / Business Support QR Transaction Confirmation.
// All endpoints, fields and the certificate/signature scheme are login-gated => UNCONFIRMED.
// Configure everything via KRUNGSRI_* env (see .env.example). This adapter will throw
// "provider not configured" until KRUNGSRI_CLIENT_ID / KRUNGSRI_CLIENT_SECRET / KRUNGSRI_BASE_URL are set.
export const krungsri = makeGenericProvider({
  id: 'krungsri',
  prefix: 'KRUNGSRI',
  required: ['KRUNGSRI_CLIENT_ID', 'KRUNGSRI_CLIENT_SECRET', 'KRUNGSRI_BASE_URL'],
  defaultBase: '',
  defaultTokenPath: '/oauth/token',
  defaultQrPath: '/qr/initiation',
});
