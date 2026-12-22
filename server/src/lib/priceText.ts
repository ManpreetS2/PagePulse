/**
 * Read prices out of a short piece of text. Every repetition is bounded, so
 * long digit runs cannot make this slow.
 */
export interface PriceToken {
  /** As written on the page, e.g. "$1,299.00". */
  raw: string;
  currency: string;
  amount: number;
  /** Words just before the price ("price", "now"), letters only. */
  label: string;
  /** "/mo", "per month", … — a price for a different quantity. */
  unit: string;
  /** Part of a range such as "$49 – $79". */
  range: boolean;
  start: number;
}

const CODES = 'USD|EUR|GBP|CAD|AUD|NZD|JPY|CNY|CHF|INR|SEK|NOK|DKK|PLN|BRL|MXN|HKD|SGD|ZAR';
const PREFIX = `US\\$|CA\\$|C\\$|A\\$|NZ\\$|HK\\$|S\\$|R\\$|(?:${CODES})(?![A-Za-z])|[$€£¥₹₩]`;
const SUFFIX = `(?:${CODES}|kr|zł)(?![A-Za-z])|[€£¥₹₩$]`;
const NUMBER = '\\d{1,12}(?:[.,\\u00a0\\u202f]\\d{3}(?!\\d)){0,5}(?:[.,]\\d{1,2}(?!\\d))?';
const PRICE = new RegExp(
  `(?<![A-Za-z])(${PREFIX})[ \\u00a0]?(${NUMBER})(?![.,]?\\d)(?:[ \\u00a0]?((?:${CODES})(?![A-Za-z])))?` +
    `|(?<![\\d.,])(${NUMBER})[ \\u00a0]?(${SUFFIX})(?!\\d)`,
  'g'
);

function toAmount(number: string): number {
  const decimals = /[.,](\d{1,2})$/.exec(number);
  const whole = (decimals ? number.slice(0, -decimals[0].length) : number).replace(/\D/g, '');
  return Number(decimals ? `${whole}.${decimals[1]}` : whole);
}

const letters = (text: string): string => text.toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim().slice(-30);

export function findPrices(text: string): PriceToken[] {
  const tokens: PriceToken[] = [];
  let previousEnd = 0;
  for (const m of text.matchAll(PRICE)) {
    const prefix = m[1];
    const number = m[2] ?? m[4]!;
    // "$59 USD" and "$59" are told apart: when unsure, ask the user.
    const currency = (m[3] ?? prefix ?? m[5]!).toUpperCase();
    const end = m.index + m[0].length;
    const between = text.slice(previousEnd, m.index);
    const unit = /^ ?(\/ ?\p{L}+|per \p{L}+)/iu.exec(text.slice(end, end + 30))?.[1] ?? '';
    const range = tokens.length > 0 && /^ ?(-|–|—|to) ?$/i.test(between);
    if (range) tokens[tokens.length - 1]!.range = true;
    tokens.push({
      raw: m[0],
      currency,
      amount: toAmount(number),
      label: letters(between),
      unit: unit.toLowerCase().replace(/\s/g, ''),
      range,
      start: m.index
    });
    previousEnd = end;
  }
  return tokens;
}
