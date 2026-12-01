// Trade prices keep their precision: $2,687.1 must not round to $2,687
export function formatPx(price: number): string {
  if (price < 1) return '$' + price.toPrecision(5);
  return '$' + price.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: price >= 1000 ? 2 : 4
  });
}
