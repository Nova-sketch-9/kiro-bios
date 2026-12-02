/**
 * skylineMath.ts
 * Pure function mapping loggedMinutes → bounded 3D tower height.
 *
 * Designed so that:
 * - 0 minutes  → MIN_HEIGHT (towers are still visible, not flat)
 * - ~600 min   → roughly MID_HEIGHT  (a good 10-hour day)
 * - 100,000+   → clamps at MAX_HEIGHT
 * - Negative   → treated as 0 (defensive)
 * - NaN / Inf  → clamps to MIN_HEIGHT  (never NaN in output)
 *
 * Uses a logarithmic curve so early minutes feel impactful and extreme
 * values don't explode the viewport. Output is ALWAYS finite and within
 * [MIN_TOWER_HEIGHT, MAX_TOWER_HEIGHT].
 */

export const MIN_TOWER_HEIGHT = 0.4   // world units — always visible
export const MAX_TOWER_HEIGHT = 8.0   // world units — fits camera frustum
const LOG_SCALE = 60                   // minutes at which height ≈ 50% of max

/**
 * Map loggedMinutes to a 3D tower height in world units.
 * Input is clamped and sanitised; output is always finite and bounded.
 */
export function minutesToTowerHeight(loggedMinutes: number): number {
  // Sanitise: treat non-finite and negative as 0
  const minutes = Number.isFinite(loggedMinutes) && loggedMinutes > 0
    ? loggedMinutes
    : 0

  if (minutes === 0) return MIN_TOWER_HEIGHT

  // Logarithmic growth: height = MIN + (MAX - MIN) * log(1 + m / SCALE) / log(1 + MAX_ASYMPTOTE / SCALE)
  // MAX_ASYMPTOTE is chosen so very large values approach (but never exceed) MAX_TOWER_HEIGHT.
  const MAX_ASYMPTOTE = 100_000
  const range = MAX_TOWER_HEIGHT - MIN_TOWER_HEIGHT
  const normalised =
    Math.log1p(minutes / LOG_SCALE) / Math.log1p(MAX_ASYMPTOTE / LOG_SCALE)

  const height = MIN_TOWER_HEIGHT + range * Math.min(1, normalised)

  // Final clamp — strictly guarantee bounds even under floating-point edge cases
  return Math.max(MIN_TOWER_HEIGHT, Math.min(MAX_TOWER_HEIGHT, height))
}

/**
 * Convenience: compute heights for all 5 cartridges in one call.
 * Returns a plain object with the same keys.
 */
export function cartridgeHeights(
  loggedMinutes: Record<string, number>,
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [id, minutes] of Object.entries(loggedMinutes)) {
    result[id] = minutesToTowerHeight(minutes)
  }
  return result
}
