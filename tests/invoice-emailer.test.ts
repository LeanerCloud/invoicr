import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the OS-specific email module so no AppleScript runs during tests.
const createEmail = vi.fn();
const createBatchEmail = vi.fn(() => true);

vi.mock('../src/email.js', () => ({
  createEmail: (...args: unknown[]) => createEmail(...args),
  createBatchEmail: (...args: unknown[]) => createBatchEmail(...args),
}));

import { sendInvoiceEmails } from '../src/lib/invoice-emailer.js';
import { buildHistoricalInvoiceContext } from '../src/lib/invoice-builder.js';
import { loadTranslations } from '../src/api/helpers/translations.js';
import type { GeneratedInvoiceInfo } from '../src/lib/email-grouper.js';
import type { ClientInfo } from '../src/lib/config-manager.js';
import type { InvoiceHistoryEntry } from '../src/lib/history-manager.js';
import type { Client, Provider } from '../src/types.js';

const provider: Provider = {
  name: 'Test Provider',
  address: { street: '1 St', city: 'Berlin' },
  phone: '+49 000',
  email: 'provider@example.com',
  bank: { name: 'Bank', iban: 'DE00', bic: 'BIC' },
  taxNumber: '123',
};

function makeClient(name: string, to: string): Client {
  return {
    name,
    address: { street: '1 St', city: 'NY' },
    language: 'en',
    invoicePrefix: 'TC',
    nextInvoiceNumber: 1,
    service: { description: 'Consulting', billingType: 'fixed', rate: 1, currency: 'USD' },
    email: { to: [to], cc: [] },
  };
}

function makeClientInfo(folder: string, client: Client): ClientInfo {
  return {
    name: folder,
    directory: `/fake/clients/${folder}`,
    configPath: `/fake/clients/${folder}/customer_data.json`,
    client,
  };
}

function makeInvoice(
  folder: string,
  invoiceNumber: string,
  overrides: Partial<InvoiceHistoryEntry> = {}
): GeneratedInvoiceInfo {
  const client = makeClient(folder, `${folder}@example.com`);
  const currency = overrides.currency ?? 'USD';
  const totalAmount = overrides.totalAmount ?? 1000;
  const taxRate = overrides.taxRate ?? 0;
  const subtotal = overrides.subtotal ?? totalAmount;
  const taxAmount = overrides.taxAmount ?? 0;
  const entry: InvoiceHistoryEntry = {
    invoiceNumber,
    date: '2026-07-01',
    month: 'June 2026',
    quantity: 1,
    rate: totalAmount,
    billingType: 'fixed',
    lineItems: [
      { description: 'Consulting', quantity: 1, rate: subtotal, billingType: 'fixed', total: subtotal },
    ],
    subtotal,
    taxRate,
    taxAmount,
    totalAmount,
    currency,
    ...overrides,
  };
  const context = buildHistoricalInvoiceContext(provider, client, loadTranslations('en'), entry);
  return {
    clientName: folder,
    clientDisplayName: folder,
    invoiceNumber: context.invoiceNumber,
    monthName: context.monthName,
    totalAmount: context.totalAmount,
    currency: context.currency,
    pdfPath: `/fake/clients/${folder}/${invoiceNumber}.pdf`,
    context,
  };
}

beforeEach(() => {
  createEmail.mockReset();
  createEmail.mockReturnValue(true);
  createBatchEmail.mockClear();
  createBatchEmail.mockReturnValue(true);
});

describe('sendInvoiceEmails', () => {
  it('combines invoices that share a recipient into one batch email', () => {
    const shared = 'shared@example.com';
    const clients = [
      makeClientInfo('a', makeClient('Client A', shared)),
      makeClientInfo('b', makeClient('Client B', shared)),
    ];
    const invoices = [makeInvoice('a', 'A-1'), makeInvoice('b', 'B-1')];

    const result = sendInvoiceEmails(invoices, provider, clients);

    expect(createBatchEmail).toHaveBeenCalledTimes(1);
    expect(createEmail).not.toHaveBeenCalled();
    // Batch email got both invoices
    expect(createBatchEmail.mock.calls[0][0]).toHaveLength(2);
    expect(createBatchEmail.mock.calls[0][0][0].client.email?.to).toEqual([shared]);
    expect(result).toMatchObject({ emailSuccess: 1, emailError: 0 });
    expect(result.groups).toEqual([
      { email: shared, invoiceNumbers: ['A-1', 'B-1'], mode: 'batch', success: true },
    ]);
  });

  it('uses the currency the invoice was billed in, not the current client config', () => {
    const clients = [makeClientInfo('a', makeClient('Client A', 'a@example.com'))];
    const invoice = makeInvoice('a', 'A-1', { currency: 'EUR' });

    sendInvoiceEmails([invoice], provider, clients);

    expect(createEmail.mock.calls[0][0]).toMatchObject({ currency: 'EUR', invoiceNumber: 'A-1' });
  });

  it('passes exact historical breakdown and conversion note to createEmail', () => {
    const currentClient = {
      ...makeClient('Client A', 'a@example.com'),
      taxRate: 0.07,
      service: { description: 'New Service', billingType: 'hourly' as const, rate: 999, currency: 'USD' as const },
    };
    const clients = [makeClientInfo('a', currentClient)];
    const conversion = { rate: 0.9, date: '2024-03-15', note: 'Converted: 2000.00 USD = 1800.00 EUR' };
    const lineItems = [
      { description: 'Historical Work', quantity: 10, rate: 180, billingType: 'hourly' as const, total: 1800 },
    ];
    const entry: InvoiceHistoryEntry = {
      invoiceNumber: 'A-42',
      date: '2024-03-31',
      month: 'March 2024',
      quantity: 10,
      rate: 180,
      billingType: 'hourly',
      lineItems,
      subtotal: 1800,
      taxRate: 0.19,
      taxAmount: 342,
      totalAmount: 2142,
      currency: 'EUR',
      conversion,
    };
    const context = buildHistoricalInvoiceContext(provider, currentClient, loadTranslations('en'), entry);
    const invoice: GeneratedInvoiceInfo = {
      clientName: 'a',
      clientDisplayName: 'Client A',
      invoiceNumber: context.invoiceNumber,
      monthName: context.monthName,
      totalAmount: context.totalAmount,
      currency: context.currency,
      pdfPath: '/fake/clients/a/A-42.pdf',
      context,
    };

    const result = sendInvoiceEmails([invoice], provider, clients);

    expect(result).toMatchObject({ emailSuccess: 1, emailError: 0 });
    expect(createEmail).toHaveBeenCalledTimes(1);
    expect(createEmail.mock.calls[0][0]).toMatchObject({
      invoiceNumber: 'A-42',
      servicePeriod: 'March 2024',
      monthName: 'March 2024',
      emailServiceDescription: 'New Service, March 2024',
      currency: 'EUR',
      lineItems,
      subtotal: 1800,
      taxRate: 0.19,
      taxAmount: 342,
      totalAmount: 2142,
      conversionNote: conversion.note,
    });
  });

  it('fails loudly without calling createEmail when context is missing', () => {
    const clients = [makeClientInfo('a', makeClient('Client A', 'a@example.com'))];
    const invoice = makeInvoice('a', 'A-1');
    delete invoice.context;

    const result = sendInvoiceEmails([invoice], provider, clients);

    expect(createEmail).not.toHaveBeenCalled();
    expect(result).toMatchObject({ emailSuccess: 0, emailError: 1 });
    expect(result.groups[0]).toMatchObject({ mode: 'single', success: false });
  });

  it('fails loudly without calling createBatchEmail when any batch invoice lacks context', () => {
    const shared = 'shared@example.com';
    const clients = [
      makeClientInfo('a', makeClient('Client A', shared)),
      makeClientInfo('b', makeClient('Client B', shared)),
    ];
    const invA = makeInvoice('a', 'A-1');
    const invB = makeInvoice('b', 'B-1');
    delete invB.context;

    const result = sendInvoiceEmails([invA, invB], provider, clients);

    expect(createBatchEmail).not.toHaveBeenCalled();
    expect(result).toMatchObject({ emailSuccess: 0, emailError: 1 });
    expect(result.groups).toEqual([
      { email: shared, invoiceNumbers: ['A-1', 'B-1'], mode: 'batch', success: false },
    ]);
  });

  it('records a failure when a single email draft cannot be created', () => {
    createEmail.mockReturnValue(false);
    const clients = [makeClientInfo('a', makeClient('Client A', 'a@example.com'))];

    const result = sendInvoiceEmails([makeInvoice('a', 'A-1')], provider, clients);

    expect(result).toMatchObject({ emailSuccess: 0, emailError: 1 });
    expect(result.groups[0]).toMatchObject({ mode: 'single', success: false });
  });

  it('reports invoices skipped because the client has no email recipient', () => {
    const noEmail = { ...makeClient('Client B', 'b@example.com'), email: undefined };
    const clients = [
      makeClientInfo('a', makeClient('Client A', 'a@example.com')),
      makeClientInfo('b', noEmail),
    ];

    const result = sendInvoiceEmails([makeInvoice('a', 'A-1'), makeInvoice('b', 'B-1')], provider, clients);

    expect(result).toMatchObject({ emailSuccess: 1, emailError: 1 });
    expect(result.groups.find(g => g.invoiceNumbers.includes('B-1'))).toMatchObject({ success: false });
  });

  it('sends separate emails for clients with different recipients', () => {
    const clients = [
      makeClientInfo('a', makeClient('Client A', 'a@example.com')),
      makeClientInfo('b', makeClient('Client B', 'b@example.com')),
    ];
    const invoices = [makeInvoice('a', 'A-1'), makeInvoice('b', 'B-1')];

    const result = sendInvoiceEmails(invoices, provider, clients);

    expect(createBatchEmail).not.toHaveBeenCalled();
    expect(createEmail).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ emailSuccess: 2, emailError: 0 });
    expect(result.groups).toHaveLength(2);
    expect(result.groups.every(g => g.mode === 'single' && g.success)).toBe(true);
  });

  it('sends one email per invoice when noBatch is set, even with a shared recipient', () => {
    const shared = 'shared@example.com';
    const clients = [
      makeClientInfo('a', makeClient('Client A', shared)),
      makeClientInfo('b', makeClient('Client B', shared)),
    ];
    const invoices = [makeInvoice('a', 'A-1'), makeInvoice('b', 'B-1')];

    const result = sendInvoiceEmails(invoices, provider, clients, { noBatch: true });

    expect(createBatchEmail).not.toHaveBeenCalled();
    expect(createEmail).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ emailSuccess: 2, emailError: 0 });
    expect(result.groups.map(g => g.email)).toEqual([shared, shared]);
  });

  it('passes test mode through to the batch email', () => {
    const shared = 'shared@example.com';
    const clients = [
      makeClientInfo('a', makeClient('Client A', shared)),
      makeClientInfo('b', makeClient('Client B', shared)),
    ];
    const invoices = [makeInvoice('a', 'A-1'), makeInvoice('b', 'B-1')];

    sendInvoiceEmails(invoices, provider, clients, { isTestMode: true });

    expect(createBatchEmail.mock.calls[0][2]).toBe(true);
  });

  it('counts a failed batch email as an error', () => {
    createBatchEmail.mockReturnValue(false);
    const shared = 'shared@example.com';
    const clients = [
      makeClientInfo('a', makeClient('Client A', shared)),
      makeClientInfo('b', makeClient('Client B', shared)),
    ];
    const invoices = [makeInvoice('a', 'A-1'), makeInvoice('b', 'B-1')];

    const result = sendInvoiceEmails(invoices, provider, clients);

    expect(result).toMatchObject({ emailSuccess: 0, emailError: 1 });
    expect(result.groups).toEqual([
      { email: shared, invoiceNumbers: ['A-1', 'B-1'], mode: 'batch', success: false },
    ]);
  });
});
