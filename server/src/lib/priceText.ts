/**
 * Read prices out of a short piece of text. A number that could be read two
 * ways is marked ambiguous and never used. Every repetition is bounded, so
 * long digit runs cannot make this slow.
 */
export interface PriceToken {
  /** As written on the page, e.g. "$1,299.00". */
  raw: string;
  currency: string;
  amount: number;
  /** Cannot be read for certain ("$249" + "99", "Model 3 499 €"). */
  ambiguous: boolean;
  /** Part of a range such as "$49 – $79". */
  range: boolean;
  start: number;
}

const CODES = 'USD|EUR|GBP|CAD|AUD|NZD|JPY|CNY|CHF|INR|SEK|NOK|DKK|PLN|BRL|MXN|HKD|SGD|ZAR';
// A symbol may follow a word directly ("Tent$249"); a lettered code may not.
const PREFIX = `(?<![A-Za-z])(?:US\\$|CA\\$|C\\$|AU\\$|A\\$|NZ\\$|HK\\$|S\\$|R\\$|Rs\\.?|(?:${CODES})(?![A-Za-z]))|[$€£¥₹₩]`;
const SUFFIX = `(?:${CODES}|kr|zł)(?![A-Za-z])|[€£¥₹₩$]`;
/** Thousands separators: dot, comma, apostrophes, and the usual spaces. */
const SEP = "[.,'’ \\u00a0\\u2009\\u202f]";
const NUMBER =
  // Indian grouping (1,29,999), then groups of three, then plain digits.
  `(?:\\d{1,2}(?:,\\d{2}){1,5},\\d{3}(?!\\d)|\\d{1,3}(?:${SEP}\\d{3}(?!\\d)){1,5}|\\d{1,12})(?:[.,]\\d{1,2}(?!\\d))?`;
const PRICE = new RegExp(
  `(${PREFIX})[ \\u00a0]?(${NUMBER})(?:[ \\u00a0]?((?:${CODES})(?![A-Za-z])))?` +
    `|(?<![\\d.,'’])(${NUMBER})[ \\u00a0]?(${SUFFIX})(?!\\d)`,
  'g'
);

function toAmount(number: string): number {
  const decimals = /[.,](\d{1,2})$/.exec(number);
  const whole = (decimals ? number.slice(0, -decimals[0].length) : number).replace(/\D/g, '');
  return Number(decimals ? `${whole}.${decimals[1]}` : whole);
}

/** Is this number only one possible reading of what is on the page? */
function isAmbiguous(text: string, start: number, end: number, number: string, raw: string, numberFirst: boolean): boolean {
  // Digits continue after or before the match, with or without a separator.
  if (/^(?:\u2063|[.,'’]?)\d/.test(text.slice(end, end + 2))) return true;
  // After a currency symbol the number plainly starts there; without one it may not.
  if (numberFirst && /\d[\u2063 .,'’\u00a0\u2009\u202f]?$/.test(text.slice(Math.max(0, start - 2), start))) return true;
  const whole = number.replace(/[.,]\d{1,2}$/, '');
  const separators = new Set(whole.replace(/\d/g, ''));
  if (separators.size > 1) return true;
  // A plain space may separate two different numbers; only a price standing alone is certain.
  return separators.has(' ') && text.trim() !== raw;
}

export function findPrices(text: string): PriceToken[] {
  const tokens: PriceToken[] = [];
  let previousEnd = 0;
  for (const m of text.matchAll(PRICE)) {
    const prefix = m[1];
    const number = m[2] ?? m[4]!;
    // "$59 USD" and "$59" are told apart: when unsure, ask the user.
    const currency = (m[3] ?? prefix ?? m[5]!).toUpperCase();
    const end = m.index + m[0].length;
    const range = tokens.length > 0 && /^ ?(-|–|—|to) ?$/i.test(text.slice(previousEnd, m.index));
    if (range) tokens[tokens.length - 1]!.range = true;
    tokens.push({
      raw: m[0],
      currency,
      amount: toAmount(number),
      ambiguous: isAmbiguous(text, m.index, end, number, m[0], prefix === undefined),
      range,
      start: m.index
    });
    previousEnd = end;
  }
  return tokens;
}
