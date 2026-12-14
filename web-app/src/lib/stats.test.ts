import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { interpretR, linearFit, pearson } from './stats'

describe('pearson / linearFit', () => {
  it('perfect and textbook cases', () => {
    expect(pearson([[1, 2], [2, 4], [3, 6]])).toBeCloseTo(1)
    expect(pearson([[1, 6], [2, 4], [3, 2]])).toBeCloseTo(-1)
    const p: [number, number][] = [[1, 2], [2, 4], [3, 5], [4, 4], [5, 5]]
    expect(pearson(p)).toBeCloseTo(0.7746, 4)
    expect(linearFit(p)).toEqual({ slope: expect.closeTo(0.6), intercept: expect.closeTo(2.2) })
  })
  it('undefined cases return null', () => {
    expect(pearson([[1, 2]])).toBeNull()
    expect(pearson([[1, 2], [1, 3]])).toBeNull()
    expect(linearFit([[2, 1], [2, 5]])).toBeNull()
  })
})

describe('interpretR', () => {
  const t = ((k: string, o?: Record<string, unknown>) => (o ? `${k}(${Object.entries(o).map(([a, b]) => `${a}=${b}`).join(',')})` : k)) as unknown as TFunction
  it('bands and small-sample caveat', () => {
    expect(interpretR(0.1, 20, t)).toBe('cor.interp(r=0.10,phrase=cor.phrase_none,caveat=)')
    expect(interpretR(-0.6, 20, t)).toContain('cor.phrase_moderate_neg')
    expect(interpretR(0.85, 5, t)).toContain('caveat=cor.caveat(count=5)')
  })
})
