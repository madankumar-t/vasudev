const { httpError } = require('./middleware/error');

// Trim strings; turn empty strings into null. Leaves non-strings alone.
function clean(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') {
    const t = value.trim();
    return t === '' ? null : t;
  }
  return value;
}

function requireString(value, field) {
  const v = clean(value);
  if (!v) throw httpError(400, `${field} is required`);
  return v;
}

function requireAmount(value, field = 'Amount') {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    throw httpError(400, `${field} must be a positive number`);
  }
  return n;
}

// Accepts YYYY-MM-DD (optionally with time). Throws on invalid date.
function requireDate(value, field = 'Date') {
  const v = clean(value);
  if (!v) throw httpError(400, `${field} is required`);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw httpError(400, `${field} is not a valid date`);
  return v;
}

function optionalDate(value, field = 'Date') {
  const v = clean(value);
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw httpError(400, `${field} is not a valid date`);
  return v;
}

function oneOf(value, allowed, field) {
  const v = clean(value);
  if (v === null) return null;
  if (!allowed.includes(v)) {
    throw httpError(400, `${field} must be one of: ${allowed.join(', ')}`);
  }
  return v;
}

function toIntOrNull(value) {
  const v = clean(value);
  if (v === null) return null;
  const n = parseInt(v, 10);
  return Number.isInteger(n) ? n : null;
}

module.exports = {
  clean,
  requireString,
  requireAmount,
  requireDate,
  optionalDate,
  oneOf,
  toIntOrNull,
};
