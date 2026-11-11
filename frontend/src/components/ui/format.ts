/** A number to `digits` significant figures, as plain text (no exponent), or '–' when missing. */
export const fmtNum = (v: number | null, digits = 3) => {
  if (v === null || !Number.isFinite(v)) return '–'
  const a = Math.abs(v)
  if (a === 0) return '0'
  if (a >= 1000) return v.toFixed(0)
  return String(Number(v.toPrecision(digits)))
}
