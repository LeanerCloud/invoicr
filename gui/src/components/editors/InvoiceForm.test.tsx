import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  preview: null as Record<string, unknown> | null
}));

vi.mock('../../hooks/useClients', () => ({
  useClient: () => ({
    data: {
      client: {
        name: 'Acme Corp',
        service: { billingType: 'hourly', currency: 'USD', rate: 100 }
      }
    },
    isLoading: false
  })
}));

vi.mock('../../hooks/useInvoice', () => ({
  useInvoicePreview: () => ({
    data: mocks.preview ? { context: mocks.preview, canGenerateEInvoice: false, availableEInvoiceFormats: [] } : undefined,
    isLoading: false,
    error: null
  }),
  useGenerateInvoice: () => ({ mutateAsync: vi.fn(), isPending: false, error: null }),
  useLibreOfficeStatus: () => ({ data: { available: false } })
}));

vi.mock('../../hooks/useTemplates', () => ({
  useTemplates: () => ({ data: { builtIn: ['default'], custom: [] } })
}));

vi.mock('../../services/api', () => ({
  fileApi: { open: vi.fn(), emailInvoice: vi.fn() },
  templatesApi: { open: vi.fn() },
  clientsApi: { getHistory: vi.fn() }
}));

import { InvoiceForm } from './InvoiceForm';

beforeEach(() => {
  mocks.preview = null;
});

describe('InvoiceForm tax preview', () => {
  it('shows Subtotal and Tax (0%) even when taxAmount is 0', () => {
    mocks.preview = {
      invoiceNumber: 'AC-1',
      invoiceDate: '1 Apr 2026',
      monthName: 'March 2026',
      quantity: 10,
      rate: 100,
      subtotal: 1000,
      taxRate: 0,
      taxAmount: 0,
      totalAmount: 1000,
      currency: 'USD'
    };

    render(<InvoiceForm persona="p" clientName="acme" onBack={() => {}} />);

    expect(screen.getByText('Subtotal:')).toBeInTheDocument();
    expect(screen.getByText('Tax (0%):')).toBeInTheDocument();
    expect(screen.getByText('$0.00')).toBeInTheDocument();
    expect(screen.getAllByText('$1000.00').length).toBeGreaterThanOrEqual(2);
  });

  it('shows Tax percentage and amount when taxRate is positive', () => {
    mocks.preview = {
      invoiceNumber: 'AC-2',
      invoiceDate: '1 Apr 2026',
      monthName: 'March 2026',
      quantity: 10,
      rate: 100,
      subtotal: 1000,
      taxRate: 0.19,
      taxAmount: 190,
      totalAmount: 1190,
      currency: 'USD'
    };

    render(<InvoiceForm persona="p" clientName="acme" onBack={() => {}} />);

    expect(screen.getByText('Tax (19%):')).toBeInTheDocument();
    expect(screen.getByText('$190.00')).toBeInTheDocument();
  });
});
