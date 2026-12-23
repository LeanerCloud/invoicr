import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  calculateTotals,
  buildLineItems,
  buildServiceDescription,
  generateInvoiceNumber,
  getServicePeriod,
  buildInvoiceContext,
  applyCurrencyConversion,
  buildHistoryEntry,
  buildHistoricalInvoiceContext,
  HistoricalInvoiceDataError,
  getDefaultBillingMonth,
  parseMonthArg,
  incrementInvoiceNumber
} from '../src/lib/invoice-builder.js';
import { clearExchangeRateCache } from '../src/lib/exchange-rate.js';
import type { Client, Provider, Translations, ResolvedLineItem } from '../src/types.js';

describe('invoice-builder', () => {
  const validProvider: Provider = {
    name: 'Test Provider',
    address: { street: '123 Main St', city: 'Berlin 10115' },
    phone: '+49 123 456789',
    email: 'test@example.com',
    bank: { name: 'Test Bank', iban: 'DE12345678901234567890', bic: 'TESTBIC' },
    taxNumber: '123/456/789'
  };

  const validClient: Client = {
    name: 'Acme Corp',
    address: { street: '456 Business Ave', city: 'New York, NY 10001' },
    language: 'en',
    invoicePrefix: 'AC',
    nextInvoiceNumber: 5,
    service: {
      description: 'Consulting Services',
      billingType: 'hourly',
      rate: 100,
      currency: 'USD'
    },
    taxRate: 0.19
  };

  const translations: Translations = {
    invoice: 'Invoice',
    serviceProvider: 'Service Provider',
    client: 'Client',
    invoiceNr: 'Invoice Nr.',
    invoiceDate: 'Invoice Date',
    dueDate: 'Due Date',
    servicePeriod: 'Service Period',
    projectReference: 'Project Reference',
    serviceChargesIntro: 'For the following services:',
    description: 'Description',
    quantity: 'Quantity',
    days: 'Days',
    hours: 'Hours',
    unitPrice: 'Unit Price',
    total: 'Total',
    subtotal: 'Subtotal',
    tax: 'Tax',
    taxNote: 'Tax exempt',
    paymentTerms: 'Payment Terms',
    paymentImmediate: 'Due immediately',
    thankYou: 'Thank you!',
    bankDetails: 'Bank Details',
    bank: 'Bank',
    iban: 'IBAN',
    bic: 'BIC',
    taxNumber: 'Tax Number',
    vatId: 'VAT ID',
    country: 'Country',
    filePrefix: 'Invoice',
    email: { subject: 'Invoice', body: 'Invoice body' }
  };

  describe('calculateTotals', () => {
    it('should calculate subtotal, tax, and total', () => {
      const lineItems: ResolvedLineItem[] = [
        { description: 'Item 1', quantity: 10, rate: 100, billingType: 'hourly', total: 1000 },
        { description: 'Item 2', quantity: 5, rate: 50, billingType: 'hourly', total: 250 }
      ];

      const result = calculateTotals(lineItems, 0.19);

      expect(result.subtotal).toBe(1250);
      expect(result.taxAmount).toBeCloseTo(237.5);
      expect(result.totalAmount).toBeCloseTo(1487.5);
    });

    it('should handle zero tax rate', () => {
      const lineItems: ResolvedLineItem[] = [
        { description: 'Item 1', quantity: 10, rate: 100, billingType: 'hourly', total: 1000 }
      ];

      const result = calculateTotals(lineItems, 0);

      expect(result.subtotal).toBe(1000);
      expect(result.taxAmount).toBe(0);
      expect(result.totalAmount).toBe(1000);
    });

    it('should handle empty line items', () => {
      const result = calculateTotals([], 0.19);

      expect(result.subtotal).toBe(0);
      expect(result.taxAmount).toBe(0);
      expect(result.totalAmount).toBe(0);
    });
  });

  describe('buildLineItems', () => {
    it('should build line items from single service', () => {
      const result = buildLineItems(validClient, 40, 'en');

      expect(result).toHaveLength(1);
      expect(result[0].description).toBe('Consulting Services');
      expect(result[0].quantity).toBe(40);
      expect(result[0].rate).toBe(100);
      expect(result[0].total).toBe(4000);
    });

    it('should build line items from client lineItems config', () => {
      const clientWithLineItems: Client = {
        ...validClient,
        lineItems: [
          { description: 'Development', quantity: 20, rate: 100, billingType: 'hourly' },
          { description: 'Setup', quantity: 500, rate: 1, billingType: 'fixed' }
        ]
      };

      const result = buildLineItems(clientWithLineItems, 0, 'en');

      expect(result).toHaveLength(2);
      expect(result[0].description).toBe('Development');
      expect(result[0].total).toBe(2000);
      expect(result[1].description).toBe('Setup');
      expect(result[1].total).toBe(500); // Fixed billing uses quantity as total
    });

    it('should handle fixed billing type', () => {
      const clientWithFixed: Client = {
        ...validClient,
        service: {
          ...validClient.service,
          billingType: 'fixed'
        }
      };

      const result = buildLineItems(clientWithFixed, 500, 'en');

      expect(result[0].total).toBe(500); // For fixed, quantity IS the total
    });
  });

  describe('buildServiceDescription', () => {
    it('should append month to service description', () => {
      const result = buildServiceDescription(validClient, 'November 2024', 'en');
      expect(result).toBe('Consulting Services, November 2024');
    });
  });

  describe('generateInvoiceNumber', () => {
    it('should generate invoice number from prefix and number', () => {
      const result = generateInvoiceNumber(validClient);
      expect(result).toBe('AC-5');
    });
  });

  describe('getServicePeriod', () => {
    it('should return service period in English', () => {
      const date = new Date(2024, 10, 15); // November 2024
      const result = getServicePeriod(date, 'en');

      expect(result.monthName).toBe('November 2024');
      expect(result.servicePeriod).toBe('November 2024');
    });

    it('should return service period in German', () => {
      const date = new Date(2024, 10, 15); // November 2024
      const result = getServicePeriod(date, 'de');

      expect(result.monthName).toBe('November 2024');
      expect(result.servicePeriod).toContain('Nov');
      expect(result.servicePeriod).toContain('2024');
    });
  });

  describe('getDefaultBillingMonth', () => {
    it('should return previous month', () => {
      const now = new Date();
      const result = getDefaultBillingMonth();

      const expectedMonth = now.getMonth() - 1 < 0 ? 11 : now.getMonth() - 1;
      expect(result.getMonth()).toBe(expectedMonth);
    });
  });

  describe('parseMonthArg', () => {
    it('should parse MM-YYYY format', () => {
      const result = parseMonthArg('11-2024');

      expect(result.getMonth()).toBe(10); // November (0-indexed)
      expect(result.getFullYear()).toBe(2024);
    });

    it('should parse single digit month', () => {
      const result = parseMonthArg('1-2025');

      expect(result.getMonth()).toBe(0); // January
      expect(result.getFullYear()).toBe(2025);
    });
  });

  describe('incrementInvoiceNumber', () => {
    it('should return new client with incremented invoice number', () => {
      const result = incrementInvoiceNumber(validClient);

      expect(result.nextInvoiceNumber).toBe(6);
      expect(validClient.nextInvoiceNumber).toBe(5); // Original unchanged
    });
  });

  describe('buildInvoiceContext', () => {
    it('should build complete invoice context', () => {
      const result = buildInvoiceContext(
        validProvider,
        validClient,
        translations,
        { quantity: 40 }
      );

      expect(result.invoiceNumber).toBe('AC-5');
      expect(result.quantity).toBe(40);
      expect(result.rate).toBe(100);
      expect(result.subtotal).toBe(4000);
      expect(result.taxAmount).toBeCloseTo(760);
      expect(result.totalAmount).toBeCloseTo(4760);
      expect(result.lineItems).toHaveLength(1);
    });

    it('should use provided billing month', () => {
      const billingMonth = new Date(2024, 5, 15); // June 2024
      const result = buildInvoiceContext(
        validProvider,
        validClient,
        translations,
        { quantity: 40, billingMonth }
      );

      expect(result.monthName).toBe('June 2024');
    });

    it('should calculate due date when payment terms set', () => {
      const clientWithTerms: Client = {
        ...validClient,
        paymentTermsDays: 30
      };

      const result = buildInvoiceContext(
        validProvider,
        clientWithTerms,
        translations,
        { quantity: 40 }
      );

      expect(result.dueDate).toBeDefined();
    });

    it('should use client bank details if specified', () => {
      const clientWithBank: Client = {
        ...validClient,
        bank: { name: 'Client Bank', iban: 'US123456789', bic: 'CLIENTBIC' }
      };

      const result = buildInvoiceContext(
        validProvider,
        clientWithBank,
        translations,
        { quantity: 40 }
      );

      expect(result.bankDetails.name).toBe('Client Bank');
    });

    it('should override servicePeriod and monthName when period is provided', () => {
      const billingMonth = new Date(2026, 5, 15); // June 2026
      const result = buildInvoiceContext(
        validProvider,
        validClient,
        translations,
        { quantity: 40, billingMonth, period: 'June 16 - 30' }
      );

      expect(result.servicePeriod).toBe('June 16 - 30');
      expect(result.monthName).toBe('June 16 - 30');
      expect(result.serviceDescription).toContain('June 16 - 30');
    });

    it('should use the calculated servicePeriod/monthName when period is not provided', () => {
      const billingMonth = new Date(2026, 5, 15); // June 2026
      const result = buildInvoiceContext(
        validProvider,
        validClient,
        translations,
        { quantity: 40, billingMonth }
      );

      expect(result.servicePeriod).toBe('June 2026');
      expect(result.monthName).toBe('June 2026');
    });

    it('should leave filenameSuffix undefined when not provided', () => {
      const result = buildInvoiceContext(validProvider, validClient, translations, { quantity: 40 });
      expect(result.filenameSuffix).toBeUndefined();
    });

    it('should pass through filenameSuffix when provided', () => {
      const result = buildInvoiceContext(
        validProvider,
        validClient,
        translations,
        { quantity: 40, period: 'June 16 - 30', filenameSuffix: 'June_16-30_2026' }
      );

      expect(result.servicePeriod).toBe('June 16 - 30');
      expect(result.filenameSuffix).toBe('June_16-30_2026');
    });
  });

  describe('applyCurrencyConversion', () => {
    afterEach(() => {
      clearExchangeRateCache();
      vi.unstubAllGlobals();
    });

    it('returns the context unchanged when invoiceCurrency is not set', async () => {
      const ctx = buildInvoiceContext(validProvider, validClient, translations, { quantity: 40 });
      const result = await applyCurrencyConversion(ctx);
      expect(result).toBe(ctx);
      expect(result.conversionNote).toBeUndefined();
    });

    it('returns the context unchanged when invoiceCurrency matches currency', async () => {
      const client: Client = {
        ...validClient,
        service: { ...validClient.service, invoiceCurrency: 'USD', includeConversion: true }
      };
      const ctx = buildInvoiceContext(validProvider, client, translations, { quantity: 40 });
      const result = await applyCurrencyConversion(ctx);
      expect(result).toBe(ctx);
    });

    it('converts totals and line items even when includeConversion is not set, without a disclosure note', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ date: '2024-03-15', rates: { EUR: 0.5 } })
      });
      vi.stubGlobal('fetch', fetchMock);

      const client: Client = {
        ...validClient,
        service: { ...validClient.service, invoiceCurrency: 'EUR' }
      };
      const ctx = buildInvoiceContext(validProvider, client, translations, { quantity: 40 });
      const result = await applyCurrencyConversion(ctx);

      expect(result.currency).toBe('EUR');
      expect(result.totalAmount).toBeCloseTo(2380); // 4760 USD * 0.5
      expect(result.conversionNote).toBeUndefined();
    });

    it('rounds converted line totals so the lines sum to the subtotal', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ date: '2024-03-15', rates: { EUR: 1.6 } })
      }));
      const client: Client = {
        ...validClient,
        taxRate: 0,
        service: { ...validClient.service, invoiceCurrency: 'EUR' }
      };
      const base = buildInvoiceContext(validProvider, client, translations, { quantity: 1 });
      const line = { description: 'Item', quantity: 1, rate: 0.01, billingType: 'fixed' as const, total: 0.01 };
      const ctx = { ...base, lineItems: [line, line], subtotal: 0.02, taxAmount: 0, totalAmount: 0.02 };

      const result = await applyCurrencyConversion(ctx);

      expect(result.lineItems.map(l => l.total)).toEqual([0.02, 0.02]);
      expect(result.subtotal).toBeCloseTo(0.04);
      expect(result.totalAmount).toBeCloseTo(0.04);
    });

    it('converts totals and line items and adds a disclosure note when includeConversion is set', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ date: '2024-03-15', rates: { EUR: 0.5 } })
      });
      vi.stubGlobal('fetch', fetchMock);

      const client: Client = {
        ...validClient,
        service: { ...validClient.service, invoiceCurrency: 'EUR', includeConversion: true }
      };
      const ctx = buildInvoiceContext(validProvider, client, translations, { quantity: 40 });
      const result = await applyCurrencyConversion(ctx);

      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('base=USD'), expect.anything());
      expect(result.currency).toBe('EUR');
      expect(result.rate).toBeCloseTo(50); // 100 USD * 0.5
      expect(result.subtotal).toBeCloseTo(2000); // 4000 USD * 0.5
      expect(result.totalAmount).toBeCloseTo(2380); // 4760 USD * 0.5
      expect(result.lineItems[0].rate).toBeCloseTo(50);
      expect(result.lineItems[0].total).toBeCloseTo(2000);
      expect(result.conversionNote).toContain('4000.00 USD');
      expect(result.conversionNote).toContain('2000.00 EUR');
    });

    it('propagates errors from the exchange rate service', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));

      const client: Client = {
        ...validClient,
        service: { ...validClient.service, invoiceCurrency: 'EUR', includeConversion: true }
      };
      const ctx = buildInvoiceContext(validProvider, client, translations, { quantity: 40 });

      await expect(applyCurrencyConversion(ctx)).rejects.toThrow(/503/);
    });

    it('stores conversion details with and without note', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ date: '2024-03-15', rates: { EUR: 0.5 } })
      }));

      const withNoteClient: Client = {
        ...validClient,
        service: { ...validClient.service, invoiceCurrency: 'EUR', includeConversion: true }
      };
      const withNote = await applyCurrencyConversion(buildInvoiceContext(validProvider, withNoteClient, translations, { quantity: 10 }));
      expect(withNote.conversion).toEqual({ rate: 0.5, date: '2024-03-15', note: withNote.conversionNote });

      const withoutNoteClient: Client = {
        ...validClient,
        service: { ...validClient.service, invoiceCurrency: 'EUR', includeConversion: false }
      };
      const withoutNote = await applyCurrencyConversion(buildInvoiceContext(validProvider, withoutNoteClient, translations, { quantity: 10 }));
      expect(withoutNote.conversion).toEqual({ rate: 0.5, date: '2024-03-15' });
    });
  });

  describe('buildHistoryEntry', () => {
    it('persists breakdown, omits undefined pdfPath, and normalizes en-GB Sept dates', () => {
      const ctx = buildInvoiceContext(validProvider, validClient, translations, { quantity: 10 });
      ctx.invoiceDate = '15 Sept 2025';
      const entry = buildHistoryEntry(ctx);
      expect(entry.date).toBe('2025-09-15');
      expect('pdfPath' in entry).toBe(false);
      expect(entry.subtotal).toBe(1000);
      expect(entry.taxRate).toBe(0.19);
      expect(entry.taxAmount).toBeCloseTo(190);
      expect(entry.billingType).toBe('hourly');
      expect(entry.lineItems).toEqual(ctx.lineItems);
      expect(entry.lineItems).not.toBe(ctx.lineItems);
    });

    it('uses quantity=1 and rate=totalAmount for fixed billing and includes pdfPath when supplied', () => {
      const fixedClient: Client = { ...validClient, service: { ...validClient.service, billingType: 'fixed' } };
      const ctx = buildInvoiceContext(validProvider, fixedClient, translations, { quantity: 500 });
      const entry = buildHistoryEntry(ctx, { date: '2025-11-15', pdfPath: '/tmp/inv.pdf' });
      expect(entry.quantity).toBe(1);
      expect(entry.rate).toBeCloseTo(595);
      expect(entry.pdfPath).toBe('/tmp/inv.pdf');
    });

    it('throws HistoricalInvoiceDataError when invoiceDate or options.date cannot be parsed', () => {
      const ctx = buildInvoiceContext(validProvider, validClient, translations, { quantity: 10 });
      ctx.invoiceDate = '2024-02-31';
      expect(() => buildHistoryEntry(ctx)).toThrow(HistoricalInvoiceDataError);
      ctx.invoiceDate = '15 Nov 2025';
      expect(() => buildHistoryEntry(ctx, { date: '2024-02-31' })).toThrow(HistoricalInvoiceDataError);
      expect(buildHistoryEntry(ctx, { date: '15.11.2025' }).date).toBe('2025-11-15');
    });
  });

  describe('buildHistoricalInvoiceContext', () => {
    afterEach(() => {
      clearExchangeRateCache();
      vi.unstubAllGlobals();
    });

    it('round-trips a converted invoice after client config changes', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ date: '2024-03-15', rates: { EUR: 0.5 } })
      }));
      const originalClient: Client = {
        ...validClient,
        paymentTermsDays: 14,
        service: { ...validClient.service, invoiceCurrency: 'EUR', includeConversion: true }
      };
      const original = await applyCurrencyConversion(
        buildInvoiceContext(validProvider, originalClient, translations, { quantity: 40, billingMonth: new Date(2024, 10, 1) })
      );
      const entry = buildHistoryEntry(original, { date: '2024-12-01' });

      const mutatedClient: Client = {
        ...originalClient,
        taxRate: 0.07,
        service: { ...originalClient.service, rate: 999, currency: 'USD', invoiceCurrency: undefined }
      };
      const rebuilt = buildHistoricalInvoiceContext(validProvider, mutatedClient, translations, entry);

      expect(rebuilt.currency).toBe('EUR');
      expect(rebuilt.lineItems).toEqual(original.lineItems);
      expect(rebuilt.subtotal).toBe(original.subtotal);
      expect(rebuilt.taxRate).toBe(0.19);
      expect(rebuilt.taxAmount).toBe(original.taxAmount);
      expect(rebuilt.totalAmount).toBe(original.totalAmount);
      expect(rebuilt.conversion).toEqual(original.conversion);
      expect(rebuilt.conversionNote).toBe(original.conversionNote);
      expect(rebuilt.dueDate).toBeDefined();
    });

    it('preserves billingType, verbatim custom period, localized German month, and note-less conversion', () => {
      const mixedClient: Client = {
        ...validClient,
        language: 'de',
        service: { ...validClient.service, billingType: 'daily' },
        lineItems: [
          { description: 'Fixed fee', quantity: 500, rate: 1, billingType: 'fixed' },
          { description: 'Days', quantity: 2, rate: 100, billingType: 'daily' }
        ]
      };
      const ctx = buildInvoiceContext(validProvider, mixedClient, translations, { quantity: 2, period: 'June 16 - 30' });
      const entry = buildHistoryEntry(ctx, { date: '2026-07-01' });
      const rebuilt = buildHistoricalInvoiceContext(validProvider, mixedClient, translations, entry);

      expect(rebuilt.billingType).toBe('daily');
      expect(rebuilt.servicePeriod).toBe('June 16 - 30');
      expect(rebuilt.monthName).toBe('June 16 - 30');
      expect(rebuilt.invoiceDate).toBe('01.07.2026');

      const deStd = buildHistoricalInvoiceContext(validProvider, mixedClient, translations, {
        ...entry, month: 'November 2024', conversion: { rate: 0.9, date: '2024-12-01' }
      });
      expect(deStd.servicePeriod).toContain('Nov');
      expect(deStd.conversion).toEqual({ rate: 0.9, date: '2024-12-01' });
      expect(deStd.conversionNote).toBeUndefined();
    });

    const baseEntry = () => ({
      invoiceNumber: 'AC-5',
      date: '2024-12-01',
      month: 'November 2024',
      quantity: 10,
      rate: 100,
      billingType: 'hourly' as const,
      lineItems: [{ description: 'Consulting', quantity: 10, rate: 100, billingType: 'hourly' as const, total: 1000 }],
      subtotal: 1000,
      taxRate: 0.19,
      taxAmount: 190,
      totalAmount: 1190,
      currency: 'EUR'
    });

    it.each([
      ['legacy entry missing breakdown', { invoiceNumber: 'AC-1', date: '2024-12-01', month: 'November 2024', quantity: 10, rate: 100, totalAmount: 1190, currency: 'EUR' }],
      ['empty lineItems', { ...baseEntry(), lineItems: [] }],
      ['non-object lineItem', { ...baseEntry(), lineItems: [null] }],
      ['line item missing total', { ...baseEntry(), lineItems: [{ description: 'X', quantity: 1, rate: 1000, billingType: 'fixed' }] }],
      ['NaN subtotal', { ...baseEntry(), subtotal: Number.NaN }],
      ['Infinity total', { ...baseEntry(), totalAmount: Number.POSITIVE_INFINITY }],
      ['invalid currency', { ...baseEntry(), currency: 'GBP' }],
      ['rollover date', { ...baseEntry(), date: '2024-02-31' }],
      ['taxRate out of range', { ...baseEntry(), taxRate: 1.5 }],
      ['non-object conversion', { ...baseEntry(), conversion: 'bad' }],
      ['non-positive conversion rate', { ...baseEntry(), conversion: { rate: 0, date: '2024-12-01' } }],
      ['invalid conversion date', { ...baseEntry(), conversion: { rate: 0.5, date: '2024-02-31' } }],
      ['line sum mismatch', { ...baseEntry(), subtotal: 900 }],
      ['tax mismatch', { ...baseEntry(), taxAmount: 100 }],
      ['total mismatch', { ...baseEntry(), totalAmount: 1500 }]
    ])('throws HistoricalInvoiceDataError for %s', (_label, badEntry) => {
      expect(() =>
        buildHistoricalInvoiceContext(validProvider, validClient, translations, badEntry as never)
      ).toThrow(HistoricalInvoiceDataError);
    });

    it('throws HistoricalInvoiceDataError when bank details cannot be resolved', () => {
      const noBankProvider: Provider = { ...validProvider, bank: undefined, banks: undefined };
      expect(() =>
        buildHistoricalInvoiceContext(noBankProvider, validClient, translations, baseEntry())
      ).toThrow(/bankDetails/);
    });
  });
});
