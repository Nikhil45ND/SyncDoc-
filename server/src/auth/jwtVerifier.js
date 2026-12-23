import crypto from 'node:crypto';

const COLLAB_COLORS = [
  '#2563EB',
  '#DC2626',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#DB2777',
  '#0891B2',
  '#4F46E5',
];

export function pickUserColor(userId) {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return COLLAB_COLORS[hash % COLLAB_COLORS.length] ?? '#2563EB';
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isCollabRole(value) {
  return value === 'owner' || value === 'editor' || value === 'viewer';
}

function decodeBase64Url(segment) {
  return Buffer.from(segment, 'base64url');
}

export function signJwtToken(payload, secret) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const bodyObj = {
    sub: payload.sub,
    iat: now,
  };
  if (payload.name) bodyObj.name = payload.name;
  if (payload.role) bodyObj.role = payload.role;
  if (payload.docRoles) bodyObj.docRoles = payload.docRoles;
  if (payload.expiresInSeconds && payload.expiresInSeconds > 0) {
    bodyObj.exp = now + payload.expiresInSeconds;
  }

  const body = Buffer.from(JSON.stringify(bodyObj)).toString('base64url');
  const signingInput = `${header}.${body}`;
  const signature = crypto.createHmac('sha256', secret).update(signingInput).digest('base64url');
  return `${signingInput}.${signature}`;
}

export function verifyJwtToken(token, secret) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerSeg, payloadSeg, sigSeg] = parts;
  if (!headerSeg || !payloadSeg || !sigSeg) return null;

  let headerJson;
  let payloadJson;
  try {
    headerJson = JSON.parse(decodeBase64Url(headerSeg).toString('utf8'));
    payloadJson = JSON.parse(decodeBase64Url(payloadSeg).toString('utf8'));
  } catch {
    return null;
  }

  if (!isRecord(headerJson) || headerJson.alg !== 'HS256') {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${headerSeg}.${payloadSeg}`)
    .digest();

  let actualSig;
  try {
    actualSig = decodeBase64Url(sigSeg);
  } catch {
    return null;
  }

  if (expectedSig.length !== actualSig.length) {
    return null;
  }
  if (!crypto.timingSafeEqual(expectedSig, actualSig)) {
    return null;
  }

  if (!isRecord(payloadJson)) return null;

  const rawSub =
    typeof payloadJson.sub === 'string'
      ? payloadJson.sub
      : typeof payloadJson.userId === 'string'
        ? payloadJson.userId
        : null;

  if (!rawSub || rawSub.trim().length === 0) return null;

  const now = Math.floor(Date.now() / 1000);
  if (typeof payloadJson.exp === 'number' && payloadJson.exp <= now) {
    return null;
  }

  const docRoles = {};
  if (isRecord(payloadJson.docRoles)) {
    for (const [docKey, roleVal] of Object.entries(payloadJson.docRoles)) {
      if (isCollabRole(roleVal)) {
        docRoles[docKey] = roleVal;
      }
    }
  }

  return {
    sub: rawSub.trim(),
    name: typeof payloadJson.name === 'string' ? payloadJson.name : undefined,
    displayName: typeof payloadJson.displayName === 'string' ? payloadJson.displayName : undefined,
    role: isCollabRole(payloadJson.role) ? payloadJson.role : undefined,
    docRoles: Object.keys(docRoles).length > 0 ? docRoles : undefined,
    exp: typeof payloadJson.exp === 'number' ? payloadJson.exp : undefined,
    iat: typeof payloadJson.iat === 'number' ? payloadJson.iat : undefined,
  };
}
