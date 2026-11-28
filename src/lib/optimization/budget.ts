function decimal(value: number) {
  const [mantissa, exponent] = String(value).split("e");
  const [integer, fraction = ""] = mantissa.split(".");
  return {
    coefficient: BigInt(integer + fraction),
    exponent: Number(exponent ?? 0) - fraction.length,
  };
}
export function affordable(budget: number, price: number, maximum: number) {
  const a = decimal(budget),
    b = decimal(price),
    exp = a.exponent - b.exponent;
  const ratio =
    (a.coefficient * 10n ** BigInt(Math.max(0, exp))) /
    (b.coefficient * 10n ** BigInt(Math.max(0, -exp)));
  return Number(ratio < BigInt(maximum) ? ratio : BigInt(maximum));
}

/** Multiply the decimal price before converting once to the JSON number. */
export function installationTotal(price: number, count: number) {
  const { coefficient, exponent } = decimal(price);
  return Number((coefficient * BigInt(count)).toString() + "e" + exponent);
}
