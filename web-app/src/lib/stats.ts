export type Pair = [number, number]

/** Pearson r; null when n < 2 or either side has zero variance. */
export function pearson(pairs: Pair[]): number | null {
  if (pairs.length < 2) return null
  const n = pairs.length
  const mx = pairs.reduce((s, [x]) => s + x, 0) / n
  const my = pairs.reduce((s, [, y]) => s + y, 0) / n
  let num = 0, dx2 = 0, dy2 = 0
  for (const [x, y] of pairs) {
    num += (x - mx) * (y - my)
    dx2 += (x - mx) ** 2
    dy2 += (y - my) ** 2
  }
  return dx2 === 0 || dy2 === 0 ? null : num / Math.sqrt(dx2 * dy2)
}

/** Least-squares y = slope·x + intercept; null when n < 2 or x is constant. */
export function linearFit(pairs: Pair[]): { slope: number; intercept: number } | null {
  if (pairs.length < 2) return null
  const n = pairs.length
  const mx = pairs.reduce((s, [x]) => s + x, 0) / n
  const my = pairs.reduce((s, [, y]) => s + y, 0) / n
  let num = 0, den = 0
  for (const [x, y] of pairs) {
    num += (x - mx) * (y - my)
    den += (x - mx) ** 2
  }
  if (den === 0) return null
  const slope = num / den
  return { slope, intercept: my - slope * mx }
}

type T = (key: string, opts?: Record<string, unknown>) => string

/** Whole-phrase wording (not composed fragments) so every language reads right. */
export function interpretR(r: number, n: number, t: T): string {
  const mag = Math.abs(r)
  const pos = r > 0
  const phrase =
    mag < 0.2 ? 'cor.phrase_none'
      : mag < 0.5 ? (pos ? 'cor.phrase_weak_pos' : 'cor.phrase_weak_neg')
        : mag < 0.8 ? (pos ? 'cor.phrase_moderate_pos' : 'cor.phrase_moderate_neg')
          : pos ? 'cor.phrase_strong_pos' : 'cor.phrase_strong_neg'
  const caveat = n < 10 ? t('cor.caveat', { count: n }) : ''
  return t('cor.interp', { r: r.toFixed(2), phrase: t(phrase), caveat })
}
