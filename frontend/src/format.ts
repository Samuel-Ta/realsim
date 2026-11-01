// Number formatting shared by the measurement views.

/** Decimals that show an uncertainty to two significant figures. */
export function decimalsFor(sigma: number): number {
  if (!(sigma > 0) || !Number.isFinite(sigma)) return 3
  return Math.min(6, Math.max(0, 1 - Math.floor(Math.log10(sigma))))
}

/** "9.79 ± 0.06": the value rounded to the precision its uncertainty supports. */
export function withSigma(value: number, sigma: number): string {
  const d = decimalsFor(sigma)
  return `${value.toFixed(d)} ± ${sigma.toFixed(d)}`
}

export const signed = (v: number, d: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`
