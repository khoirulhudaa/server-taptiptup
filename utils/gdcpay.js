// utils/gdcpay.js — client API SNAP GDC (Node.js 18+, pakai fetch bawaan)
const crypto = require('crypto');

const {
  GDC_BASE_URL = 'https://neo-sandbox-api.gdc.co.id/snap',
  GDC_CLIENT_KEY,
  GDC_CLIENT_SECRET,
  GDC_PARTNER_ID,
  GDC_PRIVATE_KEY,        // PEM, baris baru ditulis \n di .env
  GDC_MERCHANT_ID,
  GDC_ACCOUNT_NUMBER,
  GDC_CHANNEL_ID = '95221',
} = process.env;

// ISO 8601 zona WIB, contoh: 2026-12-31T17:09:00+07:00
const timestamp = () =>
  new Date(Date.now() + 7 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, '+07:00');

const request = async (path, headers, body) => {
  const res = await fetch(`${GDC_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  // responseCode sukses diawali "200", mis. 2007300
  if (!res.ok || !String(data.responseCode || '').startsWith('200')) {
    const err = new Error(`GDC ${res.status} ${data.responseCode || ''} ${data.responseMessage || ''}`.trim());
    err.response = data;
    throw err;
  }
  return data;
};

// ── Access token B2B (signature asimetris SHA256withRSA) ──
let cache = { token: null, expiresAt: 0 };

const getAccessToken = async () => {
  if (cache.token && Date.now() < cache.expiresAt) return cache.token;

  const ts = timestamp();
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(`${GDC_CLIENT_KEY}|${ts}`)
    .sign(GDC_PRIVATE_KEY.replace(/\\n/g, '\n'), 'base64');

  const data = await request(
    '/v1.0/access-token/b2b',
    { 'Client-Key': GDC_CLIENT_KEY, 'X-Timestamp': ts, 'X-Signature': signature },
    JSON.stringify({ grantType: 'client_credentials' })
  );

  // dipotong 60 detik supaya tidak memakai token yang hampir habis
  cache = { token: data.accessToken, expiresAt: Date.now() + (Number(data.expiresIn || 900) - 60) * 1000 };
  return cache.token;
};

// ── Signature transaksi (standar SNAP BI: HMAC-SHA512) ──
// PERLU DIVERIFIKASI: path yang ditandatangani tanpa prefix /snap (mengikuti contoh Target-Path GDC)
const buildStringToSign = ({ method, path, token, body, ts }) => {
  const bodyHash = crypto.createHash('sha256').update(body).digest('hex');
  return `${method}:${path}:${token}:${bodyHash}:${ts}`;
};

const signTransaction = (params) =>
  crypto.createHmac('sha512', GDC_CLIENT_SECRET).update(buildStringToSign(params)).digest('base64');

const newExternalId = () => `${Date.now()}${crypto.randomInt(100000, 999999)}`;

const post = async (path, payload, externalId = newExternalId()) => {
  const token = await getAccessToken();
  const ts = timestamp();
  const body = JSON.stringify(payload); // string yang sama dipakai untuk hash dan dikirim

  return request(path, {
    Authorization: `Bearer ${token}`,
    'X-PARTNER-ID': GDC_PARTNER_ID,
    'X-TIMESTAMP': ts,
    'X-EXTERNAL-ID': externalId,
    'X-SIGNATURE': signTransaction({ method: 'POST', path, token, body, ts }),
    'CHANNEL-ID': GDC_CHANNEL_ID,
  }, body);
};

const money = (n) => ({ value: Number(n).toFixed(2), currency: 'IDR' });

exports.createQris = async ({ orderId, amount, remarks }) => {
  const externalId = newExternalId(); // disimpan, dipakai lagi saat cek status
  const data = await post('/v1.0/qr/qr-mpm-generate', {
    partnerReferenceNo: orderId,
    amount: money(amount),
    feeAmount: money(0),
    merchantId: GDC_MERCHANT_ID,
    additionalInfo: { accountNumber: GDC_ACCOUNT_NUMBER, remarks },
  }, externalId);

  return { qrContent: data.qrContent, referenceNo: data.referenceNo, externalId };
};

exports.queryQris = ({ orderId, referenceNo, externalId }) =>
  post('/v1.0/qr/qr-mpm-query', {
    originalReferenceNo: referenceNo,
    originalPartnerReferenceNo: orderId,
    originalExternalId: externalId,
    serviceCode: '47',
  });

// dipakai scripts/cek-signature.js
exports.helpers = { timestamp, getAccessToken, buildStringToSign, signTransaction, newExternalId };