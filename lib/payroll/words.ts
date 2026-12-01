/** Amount in words for payslips / letters: amountInWords(120000) → "Rupees One Hundred Twenty Thousand Only". */
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const SCALES = ["", "Thousand", "Million", "Billion", "Trillion"];

function below1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) { parts.push(`${ONES[Math.floor(n / 100)]} Hundred`); n %= 100; }
  if (n >= 20) { parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "")); }
  else if (n > 0) parts.push(ONES[n]);
  return parts.join(" ");
}

/** Whole number in English words ("Zero" for 0). */
export function numberToWords(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "Zero";
  const groups: string[] = [];
  for (let i = 0; n > 0 && i < SCALES.length; i++, n = Math.floor(n / 1000)) {
    const chunk = n % 1000;
    if (chunk) groups.unshift(`${below1000(chunk)}${SCALES[i] ? ` ${SCALES[i]}` : ""}`);
  }
  return groups.join(" ");
}

const UNITS: Record<string, [string, string]> = {
  PKR: ["Rupees", "Paisa"], INR: ["Rupees", "Paise"], USD: ["Dollars", "Cents"], AED: ["Dirhams", "Fils"], GBP: ["Pounds", "Pence"], EUR: ["Euros", "Cents"], SAR: ["Riyals", "Halalas"],
};

/** "Rupees One Hundred Twenty Thousand Only" / "Rupees Five Hundred and Fifty Paisa Only". */
export function amountInWords(amount: number, currency = "PKR"): string {
  const [major, minor] = UNITS[currency] ?? [currency, "Cents"];
  const cents = Math.round(Math.abs(amount) * 100);
  const whole = Math.floor(cents / 100), frac = cents % 100;
  return `${amount < 0 ? "Minus " : ""}${major} ${numberToWords(whole)}${frac ? ` and ${numberToWords(frac)} ${minor}` : ""} Only`;
}
