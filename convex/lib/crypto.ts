/** HMAC-SHA256 → base64, via Web Crypto — used for X's webhook CRC response. */

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function toBase64(bytes: Uint8Array): string {
  let result = ''
  let i = 0
  for (; i + 3 <= bytes.length; i += 3) {
    const chunk = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    result +=
      BASE64_CHARS[(chunk >> 18) & 63] +
      BASE64_CHARS[(chunk >> 12) & 63] +
      BASE64_CHARS[(chunk >> 6) & 63] +
      BASE64_CHARS[chunk & 63]
  }
  const remaining = bytes.length - i
  if (remaining === 1) {
    const chunk = bytes[i] << 16
    result += BASE64_CHARS[(chunk >> 18) & 63] + BASE64_CHARS[(chunk >> 12) & 63] + '=='
  } else if (remaining === 2) {
    const chunk = (bytes[i] << 16) | (bytes[i + 1] << 8)
    result +=
      BASE64_CHARS[(chunk >> 18) & 63] +
      BASE64_CHARS[(chunk >> 12) & 63] +
      BASE64_CHARS[(chunk >> 6) & 63] +
      '='
  }
  return result
}

export async function hmacSha256Base64(key: string, message: string): Promise<string> {
  const enc = new TextEncoder()
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(message))
  return toBase64(new Uint8Array(signature))
}

/** Base64 of an arbitrary string, for HTTP Basic credentials. */
export function base64OfString(value: string): string {
  return toBase64(new TextEncoder().encode(value))
}

/**
 * base64url — base64 with the URL-unsafe characters swapped and the padding
 * dropped, which is the encoding OAuth 2.0's PKCE extension requires for
 * both halves of the challenge (RFC 7636 §4.1–4.2). Plain base64 would put
 * `+`, `/` and `=` into a query parameter, where they either need escaping
 * or silently change meaning.
 */
function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A cryptographically random base64url string, for PKCE verifiers and state. */
export function randomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return toBase64Url(bytes)
}

/** SHA-256 → base64url. The PKCE `S256` code challenge of a verifier. */
export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return toBase64Url(new Uint8Array(digest))
}

/**
 * Constant-time string comparison, for secrets (webhook signatures, API
 * keys) — an early-exit === leaks how much of a guess matched via timing.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const bytesA = enc.encode(a)
  const bytesB = enc.encode(b)
  let diff = bytesA.length ^ bytesB.length
  const length = Math.max(bytesA.length, bytesB.length)
  for (let i = 0; i < length; i++) {
    diff |= (bytesA[i % bytesA.length] ?? 0) ^ (bytesB[i % bytesB.length] ?? 0)
  }
  return diff === 0
}
