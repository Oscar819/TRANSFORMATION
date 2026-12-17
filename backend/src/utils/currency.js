/**
 * Decimal-safe currency utilities for Ghana Cedis (GH₵) and Pesewas.
 * All internal calculations use integer pesewas (1 GH₵ = 100 pesewas).
 */

function toPesewas(cedisInput) {
  if (typeof cedisInput === 'number') {
    if (!Number.isFinite(cedisInput)) throw new Error('Invalid currency amount');
    return Math.round(cedisInput * 100);
  }
  const str = String(cedisInput).trim().replace(/^GH₵\s*/i, '').replace(/,/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error(`Invalid currency format: ${cedisInput}`);
  }
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [whole, frac = ''] = unsigned.split('.');
  const pesewas = parseInt(whole, 10) * 100 + parseInt(frac.padEnd(2, '0'), 10);
  return negative ? -pesewas : pesewas;
}

function toCedis(pesewas) {
  const n = Number(pesewas);
  return Number((n / 100).toFixed(2));
}

function formatGhc(pesewas) {
  const n = Number(pesewas);
  const abs = Math.abs(n);
  const cedis = (abs / 100).toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `-GH₵${cedis}` : `GH₵${cedis}`;
}

/**
 * Splits totalCostPesewas across memberCount members so that
 * sum(shares) === totalCostPesewas exactly.
 */
function calculateLevyShares(totalCostPesewas, memberCount) {
  if (!Number.isInteger(totalCostPesewas) || totalCostPesewas <= 0) {
    throw new Error('Total cost must be a positive integer in pesewas');
  }
  if (!Number.isInteger(memberCount) || memberCount <= 0) {
    throw new Error('Member count must be a positive integer');
  }
  const baseShare = Math.floor(totalCostPesewas / memberCount);
  const remainder = totalCostPesewas % memberCount;
  const shares = [];
  for (let i = 0; i < memberCount; i++) {
    shares.push(baseShare + (i < remainder ? 1 : 0));
  }
  return { baseShare, remainder, shares };
}

module.exports = {
  toPesewas,
  toCedis,
  formatGhc,
  calculateLevyShares,
};
