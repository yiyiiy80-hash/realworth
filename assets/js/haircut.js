// RealWorth realizable-value model (transparent, auditable).
// A token position is only worth what the market can absorb. For each
// position we estimate an exit factor in [0.02, 1] from two live signals:
//   reserveFactor = reserve / (reserve + 2 * positionUsd)
//     -> selling into a pool moves price; the bigger your position is
//        relative to total pool reserve, the less you actually realize.
//   volumeFactor  = vol24 / (vol24 + positionUsd)
//     -> if a full day of trading is smaller than your bag, exit takes
//        days and price will not wait for you.
// factor = sqrt(reserveFactor * volumeFactor), floored at 0.02.
// Majors (deep reserve + volume) stay ~1.00. Long-tail bags get cut hard.
export function exitFactor({ positionUsd, reserveUsd, volume24hUsd }) {
  if (!(positionUsd > 0)) return 1;
  const reserve = Math.max(0, reserveUsd || 0);
  const vol = Math.max(0, volume24hUsd || 0);
  if (reserve === 0 && vol === 0) return 0.02; // no market found: assume dust
  const reserveFactor = reserve / (reserve + 2 * positionUsd);
  const volumeFactor = vol / (vol + positionUsd);
  const f = Math.sqrt(Math.max(0, reserveFactor * volumeFactor));
  return Math.min(1, Math.max(0.02, f));
}

export function gradeOf(factor) {
  if (factor >= 0.97) return { label: 'SOLID', tone: 'solid' };
  if (factor >= 0.85) return { label: 'MOSTLY REAL', tone: 'mostly' };
  if (factor >= 0.55) return { label: 'THIN EXIT', tone: 'thin' };
  if (factor >= 0.25) return { label: 'TRAPPED', tone: 'trapped' };
  return { label: 'MIRAGE MONEY', tone: 'mirage' };
}

export function valuePortfolio(positions) {
  const rows = positions.map((p) => {
    const nominal = (p.amount || 0) * (p.priceUsd || 0);
    const factor = exitFactor({
      positionUsd: nominal,
      reserveUsd: p.reserveUsd,
      volume24hUsd: p.volume24hUsd,
    });
    return { ...p, nominal, factor, realizable: nominal * factor, grade: gradeOf(factor) };
  }).sort((a, b) => b.nominal - a.nominal);
  const nominal = rows.reduce((s, r) => s + r.nominal, 0);
  const realizable = rows.reduce((s, r) => s + r.realizable, 0);
  return {
    rows, nominal, realizable,
    mirage: nominal - realizable,
    realPct: nominal > 0 ? (realizable / nominal) * 100 : 100,
  };
}
