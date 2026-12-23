export type DateFormat = 'short' | 'long';

/**
 * English dates: 'short' renders "1 Oct 2026" (default), 'long' renders
 * "October 1, 2026". German dates are always dd.mm.yyyy.
 */
export function formatDate(date: Date, lang: string, style: DateFormat = 'short'): string {
  if (lang === 'de') {
    return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  if (style === 'long') {
    return date.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatCurrency(amount: number, currency: string, lang: string): string {
  if (currency === 'USD') {
    return '$' + amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (lang === 'en') {
    return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }
  return amount.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

export function formatQuantity(qty: number, lang: string): string {
  if (lang === 'en') {
    return qty.toString();
  }
  return qty.toString().replace('.', ',');
}

export function getServiceDescription(description: string | { de?: string; en?: string }, lang: string): string {
  if (typeof description === 'string') {
    return description;
  }
  return description[lang as 'de' | 'en'] || description.de || description.en || '';
}

export function getTranslatedCountry(country: string | { de?: string; en?: string } | undefined, lang: string): string | undefined {
  if (!country) return undefined;
  if (typeof country === 'string') {
    return country;
  }
  return country[lang as 'de' | 'en'] || country.de || country.en || '';
}

/**
 * Calculate due date by adding days to a base date
 */
export function calculateDueDate(baseDate: Date, days: number): Date {
  const dueDate = new Date(baseDate);
  dueDate.setDate(dueDate.getDate() + days);
  return dueDate;
}

/**
 * Format a due date based on language
 */
export function formatDueDate(date: Date, lang: string, style: DateFormat = 'short'): string {
  return formatDate(date, lang, style);
}

const ENGLISH_MONTHS: Record<string, number> = {
  Jan: 1, January: 1,
  Feb: 2, February: 2,
  Mar: 3, March: 3,
  Apr: 4, April: 4,
  May: 5,
  Jun: 6, June: 6,
  Jul: 7, July: 7,
  Aug: 8, August: 8,
  Sep: 9, Sept: 9, September: 9,
  Oct: 10, October: 10,
  Nov: 11, November: 11,
  Dec: 12, December: 12
};

function makeValidLocalDate(year: number, month: number, day: number): Date | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

/**
 * Format a Date as YYYY-MM-DD in local time without UTC shifting.
 */
export function formatLocalISODate(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parse ISO (YYYY-MM-DD), German (DD.MM.YYYY), or English short/long dates
 * into a local Date, rejecting calendar rollover such as 2024-02-31.
 */
export function parseCalendarDate(dateStr: string): Date | null {
  const trimmed = dateStr.trim();

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    return makeValidLocalDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  const deMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (deMatch) {
    return makeValidLocalDate(Number(deMatch[3]), Number(deMatch[2]), Number(deMatch[1]));
  }

  const enShortMatch = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(trimmed);
  if (enShortMatch && Object.hasOwn(ENGLISH_MONTHS, enShortMatch[2])) {
    return makeValidLocalDate(
      Number(enShortMatch[3]),
      ENGLISH_MONTHS[enShortMatch[2]],
      Number(enShortMatch[1])
    );
  }

  const enLongMatch = /^([A-Za-z]+)\s+(\d{1,2})(?:,\s*|\s+)(\d{4})$/.exec(trimmed);
  if (enLongMatch && Object.hasOwn(ENGLISH_MONTHS, enLongMatch[1])) {
    return makeValidLocalDate(
      Number(enLongMatch[3]),
      ENGLISH_MONTHS[enLongMatch[1]],
      Number(enLongMatch[2])
    );
  }

  return null;
}

/**
 * Sanitize free text (e.g. a month name or custom billing period) for use as
 * part of a filename: strip filesystem-unsafe characters and collapse all
 * whitespace to underscores.
 */
export function sanitizeFilenamePart(text: string): string {
  return text.replace(/[/\\:*?"<>|]/g, '').replace(/\s+/g, '_');
}

