import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const createEmail = vi.fn(() => true);
const createBatchEmail = vi.fn(() => true);

vi.mock('../../src/email.js', () => ({
  createEmail: (...args: unknown[]) => createEmail(...args),
  createBatchEmail: (...args: unknown[]) => createBatchEmail(...args)
}));

import { emailInvoice, batchEmailInvoices } from '../../src/api/routes/files.js';
import type { ApiRequest, ApiResponse, ServerContext } from '../../src/api/types.js';
import { validProvider, validClient } from './test-utils.js';

function makeResponse() {
  const res = {
    status: 200,
    payload: undefined as unknown,
    json(data: unknown, status = 200) {
      res.status = status;
      res.payload = data;
    },
    error(message: string, status = 500) {
      res.status = status;
      res.payload = { error: message };
    }
  };
  return res as ApiResponse & { status: number; payload: unknown };
}

describe('emailInvoice historical context', () => {
  let tempDir: string;
  let clientDir: string;
  let pdfPath: string;
  let serverCtx: ServerContext;

  beforeEach(() => {
    createEmail.mockReset();
    createEmail.mockReturnValue(true);
    createBatchEmail.mockReset();
    createBatchEmail.mockReturnValue(true);

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicr-email-ctx-'));
    const clientsDir = path.join(tempDir, 'clients');
    clientDir = path.join(clientsDir, 'conv-client');
    fs.mkdirSync(clientDir, { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'provider.json'), JSON.stringify(validProvider));
    fs.writeFileSync(path.join(clientDir, 'customer_data.json'), JSON.stringify({
      ...validClient,
      taxRate: 0.07,
      service: { ...validClient.service, rate: 999, currency: 'USD' }
    }));
    pdfPath = path.join(clientDir, 'Invoice_TC-1_November_2024.pdf');
    fs.writeFileSync(pdfPath, 'fake pdf');

    serverCtx = {
      basePath: tempDir,
      getPersonaPaths: () => ({
        provider: path.join(tempDir, 'provider.json'),
        clients: clientsDir
      })
    } as ServerContext;
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('passes the exact converted historical InvoiceContext to createEmail', async () => {
    const conversion = { rate: 0.5, date: '2024-11-30', note: 'Converted: 4000.00 USD = 2000.00 EUR' };
    const lineItems = [{ description: 'Consulting Services', quantity: 40, rate: 50, billingType: 'hourly', total: 2000 }];
    fs.writeFileSync(path.join(clientDir, 'history.json'), JSON.stringify({
      invoices: [{
        invoiceNumber: 'TC-1',
        date: '2024-11-30',
        month: 'November 2024',
        quantity: 40,
        rate: 50,
        billingType: 'hourly',
        lineItems,
        subtotal: 2000,
        taxRate: 0.19,
        taxAmount: 380,
        totalAmount: 2380,
        currency: 'EUR',
        conversion,
        pdfPath
      }]
    }));

    const res = makeResponse();
    await emailInvoice(serverCtx)(
      { params: { persona: 'test' }, body: { clientName: 'conv-client', pdfPath, testMode: true } } as ApiRequest,
      res
    );

    expect(res.status).toBe(200);
    expect(createEmail).toHaveBeenCalledTimes(1);
    expect(createEmail.mock.calls[0][0]).toMatchObject({
      invoiceNumber: 'TC-1',
      monthName: 'November 2024',
      currency: 'EUR',
      lineItems,
      subtotal: 2000,
      taxRate: 0.19,
      taxAmount: 380,
      totalAmount: 2380,
      conversion,
      conversionNote: conversion.note
    });
  });

  it('returns 400 without calling createEmail for a legacy history entry', async () => {
    fs.writeFileSync(path.join(clientDir, 'history.json'), JSON.stringify({
      invoices: [{
        invoiceNumber: 'TC-1', date: '2024-11-30', month: 'November 2024',
        quantity: 40, rate: 50, totalAmount: 2380, currency: 'EUR', pdfPath
      }]
    }));

    const res = makeResponse();
    await emailInvoice(serverCtx)(
      { params: { persona: 'test' }, body: { clientName: 'conv-client', pdfPath, testMode: true } } as ApiRequest,
      res
    );

    expect(res.status).toBe(400);
    expect(createEmail).not.toHaveBeenCalled();
  });

  it('returns 404 without calling createEmail when history.json has no matching entry', async () => {
    fs.writeFileSync(path.join(clientDir, 'history.json'), JSON.stringify({
      invoices: [{
        invoiceNumber: 'TC-99', date: '2024-11-30', month: 'November 2024',
        quantity: 1, rate: 100, totalAmount: 100, currency: 'EUR', pdfPath: '/other/TC-99.pdf'
      }]
    }));

    const res = makeResponse();
    await emailInvoice(serverCtx)(
      { params: { persona: 'test' }, body: { clientName: 'conv-client', pdfPath, testMode: true } } as ApiRequest,
      res
    );

    expect(res.status).toBe(404);
    expect(createEmail).not.toHaveBeenCalled();
  });
});

describe('batchEmailInvoices historical context', () => {
  let tempDir: string;
  let clientsDir: string;
  let serverCtx: ServerContext;

  function setupClient(folder: string, email: string, overrides: Record<string, unknown> = {}) {
    const dir = path.join(clientsDir, folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'customer_data.json'), JSON.stringify({
      ...validClient,
      name: folder,
      email: { to: [email] },
      ...overrides
    }));
    const pdf = path.join(dir, `Invoice_${folder}-1_November_2024.pdf`);
    fs.writeFileSync(pdf, 'fake pdf');
    return { dir, pdf };
  }

  function writeValidHistory(dir: string, invoiceNumber: string, pdfPath: string, overrides: Record<string, unknown> = {}) {
    const lineItems = [{ description: 'Consulting Services', quantity: 40, rate: 50, billingType: 'hourly', total: 2000 }];
    fs.writeFileSync(path.join(dir, 'history.json'), JSON.stringify({
      invoices: [{
        invoiceNumber,
        date: '2024-11-30',
        month: 'November 2024',
        quantity: 40,
        rate: 50,
        billingType: 'hourly',
        lineItems,
        subtotal: 2000,
        taxRate: 0.19,
        taxAmount: 380,
        totalAmount: 2380,
        currency: 'EUR',
        pdfPath,
        ...overrides
      }]
    }));
  }

  beforeEach(() => {
    createEmail.mockReset();
    createEmail.mockReturnValue(true);
    createBatchEmail.mockReset();
    createBatchEmail.mockReturnValue(true);

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicr-batch-email-ctx-'));
    clientsDir = path.join(tempDir, 'clients');
    fs.mkdirSync(clientsDir, { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'provider.json'), JSON.stringify(validProvider));

    serverCtx = {
      basePath: tempDir,
      getPersonaPaths: () => ({
        provider: path.join(tempDir, 'provider.json'),
        clients: clientsDir
      })
    } as ServerContext;
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('passes exact converted historical context to createEmail for a single-item batch', async () => {
    const conversion = { rate: 0.5, date: '2024-11-30', note: 'Converted: 4000.00 USD = 2000.00 EUR' };
    const { dir, pdf } = setupClient('single-c', 'one@example.com');
    writeValidHistory(dir, 'SC-1', pdf, { conversion });

    const res = makeResponse();
    await batchEmailInvoices(serverCtx)(
      { params: { persona: 'test' }, body: { invoices: [{ clientName: 'single-c', pdfPath: pdf }], testMode: true } } as ApiRequest,
      res
    );

    expect(res.status).toBe(200);
    expect(createEmail).toHaveBeenCalledTimes(1);
    expect(createBatchEmail).not.toHaveBeenCalled();
    expect(createEmail.mock.calls[0][0]).toMatchObject({
      invoiceNumber: 'SC-1',
      monthName: 'November 2024',
      currency: 'EUR',
      subtotal: 2000,
      taxRate: 0.19,
      taxAmount: 380,
      totalAmount: 2380,
      conversion,
      conversionNote: conversion.note
    });
  });

  it('passes exact historical amounts and currencies to createBatchEmail for shared recipients', async () => {
    const a = setupClient('client-a', 'shared@example.com');
    const b = setupClient('client-b', 'shared@example.com');
    writeValidHistory(a.dir, 'CA-1', a.pdf, { currency: 'USD', totalAmount: 2380 });
    writeValidHistory(b.dir, 'CB-1', b.pdf, { currency: 'EUR', totalAmount: 1190, subtotal: 1000, taxAmount: 190, lineItems: [{ description: 'Support', quantity: 1, rate: 1000, billingType: 'fixed', total: 1000 }] });

    const res = makeResponse();
    await batchEmailInvoices(serverCtx)(
      {
        params: { persona: 'test' },
        body: {
          invoices: [
            { clientName: 'client-a', pdfPath: a.pdf },
            { clientName: 'client-b', pdfPath: b.pdf }
          ]
        }
      } as ApiRequest,
      res
    );

    expect(res.status).toBe(200);
    expect(createEmail).not.toHaveBeenCalled();
    expect(createBatchEmail).toHaveBeenCalledTimes(1);
    expect(createBatchEmail.mock.calls[0][0]).toMatchObject([
      { invoiceNumber: 'CA-1', monthName: 'November 2024', totalAmount: 2380, currency: 'USD' },
      { invoiceNumber: 'CB-1', monthName: 'November 2024', totalAmount: 1190, currency: 'EUR' }
    ]);
  });

  it('returns 400 on corrupt history.json without sending any emails', async () => {
    const { dir, pdf } = setupClient('corrupt-c', 'one@example.com');
    fs.writeFileSync(path.join(dir, 'history.json'), '{bad json');

    const res = makeResponse();
    await batchEmailInvoices(serverCtx)(
      { params: { persona: 'test' }, body: { invoices: [{ clientName: 'corrupt-c', pdfPath: pdf }] } } as ApiRequest,
      res
    );

    expect(res.status).toBe(400);
    expect(createEmail).not.toHaveBeenCalled();
    expect(createBatchEmail).not.toHaveBeenCalled();
  });

  it('returns 400 on a legacy history entry missing monetary breakdown without sending any emails', async () => {
    const { dir, pdf } = setupClient('legacy-c', 'one@example.com');
    fs.writeFileSync(path.join(dir, 'history.json'), JSON.stringify({
      invoices: [{
        invoiceNumber: 'LC-1', date: '2024-11-30', month: 'November 2024',
        quantity: 40, rate: 50, totalAmount: 2000, currency: 'EUR', pdfPath: pdf
      }]
    }));

    const res = makeResponse();
    await batchEmailInvoices(serverCtx)(
      { params: { persona: 'test' }, body: { invoices: [{ clientName: 'legacy-c', pdfPath: pdf }] } } as ApiRequest,
      res
    );

    expect(res.status).toBe(400);
    expect(createEmail).not.toHaveBeenCalled();
    expect(createBatchEmail).not.toHaveBeenCalled();
  });

  it('returns 404 when no history entry matches pdfPath without sending any emails', async () => {
    const { dir, pdf } = setupClient('missing-c', 'one@example.com');
    writeValidHistory(dir, 'MC-99', '/other/MC-99.pdf');

    const res = makeResponse();
    await batchEmailInvoices(serverCtx)(
      { params: { persona: 'test' }, body: { invoices: [{ clientName: 'missing-c', pdfPath: pdf }] } } as ApiRequest,
      res
    );

    expect(res.status).toBe(404);
    expect(createEmail).not.toHaveBeenCalled();
    expect(createBatchEmail).not.toHaveBeenCalled();
  });
});
