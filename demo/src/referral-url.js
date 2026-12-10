export const maxReferralParameters = 20;

export function referralBase(value) {
  if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) return '';
  try {
    const url = new URL(value.trim());
    return ['https:', 'http:'].includes(url.protocol) && url.hostname && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function referralParametersValid(parameters = []) {
  const keys = new Set();
  if (!Array.isArray(parameters) || parameters.length > maxReferralParameters) return false;
  for (const row of parameters) {
    if (typeof row?.key !== 'string' || typeof row.value !== 'string') return false;
    const key = row.key.trim();
    if (!key && row?.value === '') continue;
    if (!/^[^\s&=#\u0000-\u001f\u007f]{1,64}$/u.test(key || '') || keys.has(key)
      || row.value.length > 512 || /[\u0000-\u001f\u007f]/.test(row.value)) return false;
    keys.add(key);
  }
  return true;
}

export function buildReferralUrl(address, parameters = [], replace = false) {
  const base = referralBase(address);
  if (!base || !referralParametersValid(parameters)) return '';
  const url = new URL(base);
  let pairs = url.search ? url.search.slice(1).split('&') : [];
  for (const { key: raw, value } of parameters) {
    const key = raw.trim();
    if (!key) continue;
    const matches = pair => new URLSearchParams(pair).has(key);
    if (pairs.some(matches)) {
      if (!replace) continue;
      pairs = pairs.filter(pair => !matches(pair));
    }
    pairs.push(new URLSearchParams([[key, value]]).toString());
  }
  // Keep unrelated query values byte-for-byte, including network-specific encodings.
  if (parameters.some(row => row.key.trim())) url.search = pairs.join('&');
  return url.href.length <= 8192 ? url.href : '';
}
