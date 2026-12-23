import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const createEmail = vi.fn(() => true);

vi.mock('../../src/email.js', () => ({
  createEmail: (...args: unknown[]) => createEmail(...args)
}));

import { emailInvoice } from '../../src/api/routes/files.js';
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

  it('falls back to PDF basename when history.json has no matching entry', async () => {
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

    expect(res.status).toBe(200);
    expect(createEmail).toHaveBeenCalledTimes(1);
    expect(createEmail.mock.calls[0][0]).toMatchObject({
      invoiceNumber: path.basename(pdfPath, '.pdf')
    });
  });
});
