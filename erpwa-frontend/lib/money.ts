/** An amount such as ₹1,095.44. Prices can have up to 4 decimals. */
export const formatMoney = (amount: number, currency = "INR", decimals = 2) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: decimals,
  }).format(amount);
