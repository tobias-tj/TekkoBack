import crypto from 'node:crypto';
import axios from 'axios';
import jwt from 'jsonwebtoken';

interface AppleJwk extends crypto.JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface AppleJwksResponse {
  keys?: AppleJwk[];
}

export interface AppleTokenPayload {
  sub: string;
  email: string;
  emailVerified: boolean;
}

const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';
const APPLE_ISSUER = 'https://appleid.apple.com';
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000;

let cachedKeys: AppleJwk[] = [];
let cachedAt = 0;

function getAllowedAudiences(): string[] {
  const configured = (process.env.APPLE_CLIENT_ID || 'com.yvagacore.tekko')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return configured.length > 0 ? configured : ['com.yvagacore.tekko'];
}

async function fetchAppleJwks(forceRefresh = false): Promise<AppleJwk[]> {
  const isFresh =
    !forceRefresh &&
    cachedKeys.length > 0 &&
    Date.now() - cachedAt < JWKS_CACHE_TTL_MS;

  if (isFresh) {
    return cachedKeys;
  }

  const response = await axios.get<AppleJwksResponse>(APPLE_JWKS_URL, {
    timeout: 8000,
  });
  const keys = Array.isArray(response.data?.keys) ? response.data.keys : [];
  if (keys.length === 0) {
    throw new Error('Apple JWKS no devolvió llaves públicas válidas');
  }

  cachedKeys = keys;
  cachedAt = Date.now();
  return cachedKeys;
}

/**
 * Verifica criptográficamente el `identityToken` emitido por Sign in with Apple
 * usando las llaves públicas JWKS oficiales de Apple (`RS256`, `iss` y `aud`).
 */
export async function verifyAppleIdentityToken(
  identityToken: string,
): Promise<AppleTokenPayload> {
  const decoded = jwt.decode(identityToken, { complete: true });
  if (!decoded || typeof decoded === 'string') {
    throw new Error('Token de Apple con formato inválido');
  }

  const kid = decoded.header?.kid;
  if (!kid) {
    throw new Error('Token de Apple sin identificador de llave (kid)');
  }

  let keys = await fetchAppleJwks(false);
  let matchingJwk = keys.find((item) => item.kid === kid);

  if (!matchingJwk) {
    // Apple pudo rotar llaves recientemente; refrescamos el caché una sola vez.
    keys = await fetchAppleJwks(true);
    matchingJwk = keys.find((item) => item.kid === kid);
  }

  if (!matchingJwk) {
    throw new Error('No se encontró llave pública de Apple coincidente');
  }

  const publicKey = crypto.createPublicKey({
    key: matchingJwk,
    format: 'jwk',
  });

  const audiences = getAllowedAudiences();
  const verified = jwt.verify(identityToken, publicKey, {
    algorithms: ['RS256'],
    issuer: APPLE_ISSUER,
    audience: audiences.length === 1 ? audiences[0] : (audiences as [string, ...string[]]),
  }) as jwt.JwtPayload;

  const sub = typeof verified.sub === 'string' ? verified.sub.trim() : '';
  const email = typeof verified.email === 'string' ? verified.email.trim() : '';
  const rawEmailVerified = verified.email_verified;
  const emailVerified =
    rawEmailVerified === true || rawEmailVerified === 'true';

  if (!sub || !email) {
    throw new Error('El token de Apple no contiene identificador o correo válido');
  }

  return {
    sub,
    email,
    emailVerified,
  };
}
