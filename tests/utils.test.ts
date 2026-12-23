import { describe, it, expect } from 'vitest';
import {
  formatDate,
  formatCurrency,
  formatQuantity,
  getServiceDescription,
  getTranslatedCountry,
  calculateDueDate,
  formatDueDate,
  parseCalendarDate,
  formatLocalISODate
} from '../src/utils.js';

describe('formatDate', () => {
  it('should format date in German style', () => {
    const date = new Date(2025, 10, 15); // November 15, 2025
    const result = formatDate(date, 'de');
    expect(result).toBe('15.11.2025');
  });

  it('should format English dates in short style by default', () => {
    const date = new Date(2025, 10, 15); // November 15, 2025
    expect(formatDate(date, 'en')).toBe('15 Nov 2025');
    expect(formatDate(date, 'en', 'short')).toBe('15 Nov 2025');
  });

  it('should format English dates in long style when requested', () => {
    const date = new Date(2025, 10, 15); // November 15, 2025
    expect(formatDate(date, 'en', 'long')).toBe('November 15, 2025');
  });

  it('should ignore the style for German dates', () => {
    const date = new Date(2025, 10, 15);
    expect(formatDate(date, 'de', 'long')).toBe('15.11.2025');
  });
});

describe('formatCurrency', () => {
  it('should format USD amounts', () => {
    expect(formatCurrency(1500, 'USD', 'en')).toBe('$1,500.00');
    expect(formatCurrency(1500.5, 'USD', 'de')).toBe('$1,500.50');
  });

  it('should format EUR amounts in English', () => {
    expect(formatCurrency(1500, 'EUR', 'en')).toBe('1,500.00 €');
  });

  it('should format EUR amounts in German', () => {
    expect(formatCurrency(1500, 'EUR', 'de')).toBe('1.500,00 €');
  });

  it('should handle decimal amounts', () => {
    expect(formatCurrency(1234.56, 'USD', 'en')).toBe('$1,234.56');
    expect(formatCurrency(1234.56, 'EUR', 'de')).toBe('1.234,56 €');
  });
});

describe('formatQuantity', () => {
  it('should format quantity in English (uses dot)', () => {
    expect(formatQuantity(10.5, 'en')).toBe('10.5');
  });

  it('should format quantity in German (uses comma)', () => {
    expect(formatQuantity(10.5, 'de')).toBe('10,5');
  });

  it('should handle whole numbers', () => {
    expect(formatQuantity(10, 'en')).toBe('10');
    expect(formatQuantity(10, 'de')).toBe('10');
  });
});

describe('getServiceDescription', () => {
  it('should return string description as-is', () => {
    expect(getServiceDescription('Consulting Services', 'en')).toBe('Consulting Services');
    expect(getServiceDescription('Consulting Services', 'de')).toBe('Consulting Services');
  });

  it('should return language-specific description from object', () => {
    const description = { de: 'Beratung', en: 'Consulting' };
    expect(getServiceDescription(description, 'en')).toBe('Consulting');
    expect(getServiceDescription(description, 'de')).toBe('Beratung');
  });

  it('should fallback to German if language not found', () => {
    const description = { de: 'Beratung' };
    expect(getServiceDescription(description, 'en')).toBe('Beratung');
  });

  it('should fallback to English if German not found', () => {
    const description = { en: 'Consulting' };
    expect(getServiceDescription(description, 'de')).toBe('Consulting');
  });

  it('should return empty string if no translations', () => {
    expect(getServiceDescription({}, 'en')).toBe('');
  });
});

describe('getTranslatedCountry', () => {
  it('should return undefined for undefined input', () => {
    expect(getTranslatedCountry(undefined, 'en')).toBeUndefined();
  });

  it('should return string country as-is', () => {
    expect(getTranslatedCountry('Germany', 'en')).toBe('Germany');
    expect(getTranslatedCountry('Germany', 'de')).toBe('Germany');
  });

  it('should return language-specific country from object', () => {
    const country = { de: 'Deutschland', en: 'Germany' };
    expect(getTranslatedCountry(country, 'en')).toBe('Germany');
    expect(getTranslatedCountry(country, 'de')).toBe('Deutschland');
  });
});

describe('calculateDueDate', () => {
  it('should add days to base date', () => {
    const baseDate = new Date(2025, 10, 1); // November 1, 2025
    const dueDate = calculateDueDate(baseDate, 30);
    expect(dueDate.getFullYear()).toBe(2025);
    expect(dueDate.getMonth()).toBe(11); // December
    expect(dueDate.getDate()).toBe(1);
  });

  it('should handle year boundary', () => {
    const baseDate = new Date(2025, 11, 15); // December 15, 2025
    const dueDate = calculateDueDate(baseDate, 30);
    expect(dueDate.getFullYear()).toBe(2026);
    expect(dueDate.getMonth()).toBe(0); // January
    expect(dueDate.getDate()).toBe(14);
  });

  it('should handle short payment terms', () => {
    const baseDate = new Date(2025, 10, 15);
    const dueDate = calculateDueDate(baseDate, 7);
    expect(dueDate.getDate()).toBe(22);
  });
});

describe('formatDueDate', () => {
  it('should format due date using formatDate', () => {
    const date = new Date(2025, 10, 15);
    expect(formatDueDate(date, 'de')).toBe('15.11.2025');
    expect(formatDueDate(date, 'en')).toBe('15 Nov 2025');
    expect(formatDueDate(date, 'en', 'long')).toBe('November 15, 2025');
  });
});

describe('formatLocalISODate', () => {
  it('formats local date components as YYYY-MM-DD', () => {
    expect(formatLocalISODate(new Date(2025, 0, 5))).toBe('2025-01-05');
    expect(formatLocalISODate(new Date(2024, 11, 31))).toBe('2024-12-31');
  });
});

describe('parseCalendarDate', () => {
  it.each([
    ['2025-11-15', '2025-11-15'],
    ['15.11.2025', '2025-11-15'],
    ['15 Nov 2025', '2025-11-15'],
    ['15 Sep 2025', '2025-09-15'],
    ['15 Sept 2025', '2025-09-15'],
    ['November 15, 2025', '2025-11-15'],
    ['July 1,2026', '2026-07-01'],
    ['July 1 2026', '2026-07-01'],
    [' 2024-02-29 ', '2024-02-29']
  ])('parses valid date %s to %s', (input, expected) => {
    const parsed = parseCalendarDate(input);
    expect(parsed).not.toBeNull();
    expect(formatLocalISODate(parsed!)).toBe(expected);
  });

  it('round-trips all 12 months formatted by formatDate in en short, en long, and de', () => {
    for (let month = 0; month < 12; month++) {
      const source = new Date(2025, month, 15);
      const expected = formatLocalISODate(source);
      for (const [lang, style] of [['en', 'short'], ['en', 'long'], ['de', 'short']] as const) {
        const parsed = parseCalendarDate(formatDate(source, lang, style));
        expect(parsed).not.toBeNull();
        expect(formatLocalISODate(parsed!)).toBe(expected);
      }
    }
  });

  it.each([
    '2024-02-31',
    '2023-02-29',
    '31.04.2024',
    'Feb 30, 2024',
    '15 Foo 2024',
    'not-a-date',
    ''
  ])('rejects invalid or rollover date %s', input => {
    expect(parseCalendarDate(input)).toBeNull();
  });
});
