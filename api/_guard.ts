/**
 * _guard.ts - request guard for the optional Cloud AI endpoints.
 *
 * Order matters (cheapest and most protective first):
 *   1. method        POST only                                  -> 405
 *   2. kill switch   CLOUD_AI_ENABLED must be exactly 'true'    -> 403   (default: off)
 *   3. rate limit    sliding window per client IP               -> 429 + Retry-After
 *   4. body size     <= 16 KB                                   -> 413
 *
 * With the kill switch off, a public deployment can never reach a paid model.
 *
 * RATE LIMIT CAVEAT: the window lives in this function instance's memory. Vercel may run
 * several instances and recycles them, so this is a best-effort brake against bursts and
 * accidental loops, not a hard global quota. For a hard guarantee use a shared store
 * (for example Upstash Redis) or Vercel's firewall rate limiting.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node'

export const MAX_BODY_BYTES = 16 * 1024
export const RATE_WINDOW_MS = 60_000
export const RATE_MAX_REQUESTS = 10
const MAX_TRACKED_IPS = 5_000

const hits = new Map<string, number[]>()

export function cloudAiEnabled(): boolean {
  return process.env.CLOUD_AI_ENABLED === 'true'
}

export function clientIp(req: VercelRequest): string {
  const forwarded = req.headers['x-forwarded-for']
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim()
  const real = req.headers['x-real-ip']
  return first || (Array.isArray(real) ? real[0] : real) || req.socket?.remoteAddress || 'unknown'
}

/** Sliding window: at most RATE_MAX_REQUESTS in any RATE_WINDOW_MS. Exported for testing. */
export function checkRateLimit(
  key: string,
  now: number = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  const cutoff = now - RATE_WINDOW_MS
  const recent = (hits.get(key) ?? []).filter((t) => t > cutoff)

  if (recent.length >= RATE_MAX_REQUESTS) {
    hits.set(key, recent)
    const retryAfterSec = Math.max(1, Math.ceil((recent[0] + RATE_WINDOW_MS - now) / 1000))
    return { allowed: false, retryAfterSec }
  }

  recent.push(now)
  hits.set(key, recent)

  // Bound memory: drop keys whose newest hit is outside the window.
  if (hits.size > MAX_TRACKED_IPS) {
    for (const [ip, times] of hits) {
      if (times[times.length - 1] <= cutoff) hits.delete(ip)
    }
  }
  return { allowed: true, retryAfterSec: 0 }
}

function bodyBytes(req: VercelRequest): number {
  const declared = Number(req.headers['content-length'] ?? 0)
  const body: unknown = req.body
  const actual =
    body === undefined || body === null
      ? 0
      : Buffer.byteLength(typeof body === 'string' ? body : JSON.stringify(body))
  return Math.max(Number.isFinite(declared) ? declared : 0, actual)
}

/** Returns true when the request may proceed. Otherwise the response is already sent. */
export function guard(req: VercelRequest, res: VercelResponse): boolean {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    res.status(405).json({ error: 'method_not_allowed' })
    return false
  }

  if (!cloudAiEnabled()) {
    res.status(403).json({
      error: 'cloud_ai_disabled',
      message: 'Cloud AI is disabled on this deployment. Use Local Smart Extract.',
    })
    return false
  }

  const limit = checkRateLimit(clientIp(req))
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec))
    res.status(429).json({ error: 'rate_limited', retryAfterSec: limit.retryAfterSec })
    return false
  }

  if (bodyBytes(req) > MAX_BODY_BYTES) {
    res.status(413).json({ error: 'payload_too_large', maxBytes: MAX_BODY_BYTES })
    return false
  }

  return true
}
