// Metro-only compatibility boundary for query-string's CommonJS decoder contract.
// Malformed/oversized components stay unchanged; no recursive recovery or regex rescans.
module.exports = function decodeUriComponent(value) {
  if (typeof value !== 'string') throw new TypeError('Expected a string');
  if (value.length > 16384) return value;
  try { return decodeURIComponent(value); } catch { return value; }
};
