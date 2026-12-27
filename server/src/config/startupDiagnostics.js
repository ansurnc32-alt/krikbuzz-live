export const codesOf = (error) => {
  const codes = new Set();
  const visit = (value, depth = 0) => {
    if (!value || depth > 4 || typeof value !== 'object') return;
    if (value.code) codes.add(String(value.code));
    if (value.cause) visit(value.cause, depth + 1);
    if (value.reason?.servers?.values) for (const server of value.reason.servers.values()) visit(server.error, depth + 1);
    if (value.errors && typeof value.errors === 'object') for (const nested of Object.values(value.errors)) visit(nested, depth + 1);
  };
  visit(error);
  return [...codes];
};

export function classifyStartupError(error, stage = 'connect') {
  if (stage === 'config') return 'configuration';
  const codes = codesOf(error);
  if (codes.some((code) => ['ENOTFOUND', 'EAI_AGAIN', 'ENODATA', 'SERVFAIL'].includes(code))) return 'DNS';
  if (codes.some((code) => code === '18' || code === 'AuthenticationFailed')) return 'authentication';
  if (codes.some((code) => code.startsWith('ERR_TLS') || code.startsWith('CERT_') || code.startsWith('ERR_SSL'))) return 'TLS';
  if (codes.some((code) => ['ETIMEDOUT', 'ESOCKETTIMEDOUT'].includes(code)) || error?.name === 'MongoServerSelectionError') return 'network timeout';
  if (codes.some((code) => ['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code)) || error?.name === 'MongoNetworkError') return 'network';
  if (error?.name === 'MongoServerError' || error?.codeName === 'AuthenticationFailed') return 'authentication';
  return 'configuration';
}

export function validateMongoUri(uri) {
  if (typeof uri !== 'string' || !uri.trim()) throw new Error('MONGODB_URI is not configured');
  const parsed = new URL(uri);
  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol) || !parsed.hostname) throw new Error('MONGODB_URI must be a valid MongoDB URI');
}
