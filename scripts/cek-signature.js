// Jalankan dari root backend: node scripts/cek-signature.js  (HANYA SANDBOX)
require('dotenv').config();
const crypto = require('crypto');
const { helpers } = require('../utils/gdcpay');

const BASE = process.env.GDC_BASE_URL || 'https://neo-sandbox-api.gdc.co.id/snap';
if (!BASE.includes('sandbox')) throw new Error('Script ini mengirim private key, hanya untuk sandbox!');
const privateKey = process.env.GDC_PRIVATE_KEY.replace(/\\n/g, '\n');

const call = async (path, headers, body) => {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
  });
  return { http: res.status, ...(await res.json().catch(() => ({}))) };
};

(async () => {
  const ts = helpers.timestamp();

  // 1. Signature access token
  const remote1 = await call('/v1.0/signature/token',
    { 'X-Timestamp': ts, 'Client-Key': process.env.GDC_CLIENT_KEY },
    JSON.stringify({ privateKey }));
  const local1 = crypto.createSign('RSA-SHA256')
    .update(`${process.env.GDC_CLIENT_KEY}|${ts}`).sign(privateKey, 'base64');
  console.log('TOKEN cocok?', remote1.signature === local1, remote1.http, remote1.responseMessage);

  // 2. Signature transaksi
  const token = await helpers.getAccessToken();
  console.log('Access token berhasil didapat');

  const path = '/v1.0/qr/qr-mpm-query';
  const body = JSON.stringify({
    originalReferenceNo: 'test', originalPartnerReferenceNo: 'test',
    originalExternalId: 'test', serviceCode: '47',
  });
  const params = { method: 'POST', path, token, body, ts };
  const local2 = helpers.signTransaction(params);

  const remote2 = await call('/v1.0/signature/transactional', {
    Authorization: `Bearer ${token}`,
    'X-Timestamp': ts,
    'X-Partner-Id': process.env.GDC_PARTNER_ID,
    'X-PartnerID': process.env.GDC_PARTNER_ID, // nama di pesan error beda dengan dokumen
    'X-Signature': local2,
    'Channel-ID': process.env.GDC_CHANNEL_ID || '95221',
    'X-External-ID': helpers.newExternalId(),
    'Target-Path': path,
    'Target-Method': 'POST',
  }, body);

  console.log('TRANSAKSI cocok?', remote2.signature === local2, remote2.http, remote2.responseMessage);
  console.log('\nstringToSign GDC :', remote2.stringToSign);
  console.log('stringToSign kita:', helpers.buildStringToSign(params));
})().catch((e) => console.error(e.message, e.response || ''));