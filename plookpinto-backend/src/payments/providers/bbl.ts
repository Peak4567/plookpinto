import { makeGenericProvider } from './generic.js';

// Bangkok Bank: QR Payment API + Thai QR Payment Inquiry API. Only the OAuth host is known
// (sandbox https://api-sandbox.bangkokbank.com/oauth/accesstoken, prod https://api.bangkokbank.com/...).
// QR create path/body and inquiry are UNCONFIRMED => configure BBL_* env.
export const bbl = makeGenericProvider({
  id: 'bbl',
  prefix: 'BBL',
  required: ['BBL_CLIENT_ID', 'BBL_CLIENT_SECRET', 'BBL_QR_CREATE_PATH'],
  defaultBase: 'https://api-sandbox.bangkokbank.com',
  defaultTokenPath: '/oauth/accesstoken',
  defaultQrPath: '',
});
