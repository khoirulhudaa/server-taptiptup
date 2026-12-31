// config/fee.js — satu-satunya tempat mengatur tarif
const RATES = [
  { from: '2000-01-01T00:00:00+07:00', rate: 0.035 },
  // Saat naik, tambah baris baru (jangan ubah baris lama), urut tanggal:
  // { from: '2027-03-01T00:00:00+07:00', rate: 0.04 },
];

const getFeeRate = (at = new Date()) =>
  RATES.filter((r) => at >= new Date(r.from)).at(-1).rate;

const getUpcoming = (at = new Date()) =>
  RATES.find((r) => new Date(r.from) > at) || null;

const calculateFee = (nominal, feeBearer = 'streamer', at = new Date()) => {
  const feeRate = getFeeRate(at);
  const percentFee = Math.round(nominal * feeRate);
  const donor = feeBearer === 'donor';
  return {
    feeRate,
    percentFee,
    grossAmount: donor ? nominal + percentFee : nominal,
    streamerReceive: donor ? nominal : nominal - percentFee,
  };
};

module.exports = { getFeeRate, getUpcoming, calculateFee };