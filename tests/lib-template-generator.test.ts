import { describe, it, expect } from 'vitest';
import PizZip from 'pizzip';
import {
  contextToTemplateData,
  generateFromTemplate,
  getTemplatePath
} from '../src/lib/template-generator.js';
import { buildInvoiceContext } from '../src/lib/invoice-builder.js';
import { loadTranslations } from '../src/api/helpers/translations.js';
import type { Client, Provider, Translations } from '../src/types.js';

describe('template-generator', () => {
  const provider: Provider = {
    name: 'Test Provider',
    address: { street: '123 Main St', city: 'Berlin 10115' },
    phone: '+49 123 456789',
    email: 'test@example.com',
    bank: { name: 'Test Bank', iban: 'DE12345678901234567890', bic: 'TESTBIC' },
    taxNumber: '123/456/789'
  };

  const baseClient: Client = {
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

  describe('contextToTemplateData', () => {
    it('defaults legalText and conversionNote to empty strings when unset', () => {
      const ctx = buildInvoiceContext(provider, baseClient, translations, { quantity: 40 });
      const data = contextToTemplateData(ctx);

      expect(data.legalText).toBe('');
      expect(data.conversionNote).toBe('');
    });

    it('passes through the client legalText', () => {
      const client: Client = { ...baseClient, legalText: 'Late payments incur a 5% fee per month overdue.' };
      const ctx = buildInvoiceContext(provider, client, translations, { quantity: 40 });
      const data = contextToTemplateData(ctx);

      expect(data.legalText).toBe('Late payments incur a 5% fee per month overdue.');
    });

    it('passes through the conversion note set on the context', () => {
      const ctx = buildInvoiceContext(provider, baseClient, translations, { quantity: 40 });
      ctx.conversionNote = 'Converted: 4000.00 USD = 2000.00 EUR (rate: 1 USD = 0.5000 EUR, as of 2024-03-15).';
      const data = contextToTemplateData(ctx);

      expect(data.conversionNote).toBe(ctx.conversionNote);
    });

    it('appends the service period to line item descriptions', () => {
      const ctx = buildInvoiceContext(provider, baseClient, translations, { quantity: 40 });
      const data = contextToTemplateData(ctx);

      expect(data.lineItems[0].description).toBe(`Consulting Services, ${ctx.monthName}`);
    });

    it('always sets showTax to true even when taxRate is 0', () => {
      const zeroTaxClient: Client = { ...baseClient, taxRate: 0 };
      const ctx = buildInvoiceContext(provider, zeroTaxClient, translations, { quantity: 40 });
      const data = contextToTemplateData(ctx);

      expect(data.showTax).toBe(true);
    });

    it.each(['default', 'detailed', 'minimal'])(
      'renders restored layout fields in %s.docx while keeping newer fields',
      async (template) => {
        const enTranslations = loadTranslations('en');
        const client: Client = {
          ...baseClient,
          taxRate: 0,
          legalText: 'Payment due in full.'
        };
        const zeroTaxProvider: Provider = {
          ...provider,
          bank: { ...provider.bank!, correspondentBic: 'CORRBIC1' }
        };
        const ctx = buildInvoiceContext(zeroTaxProvider, client, enTranslations, { quantity: 40 });
        ctx.conversionNote = 'Converted: 4000.00 USD = 3600.00 EUR (rate: 1 USD = 0.9000 EUR, as of 2024-03-15).';

        const buf = await generateFromTemplate(getTemplatePath(template), contextToTemplateData(ctx));
        const rawXml = new PizZip(buf).file('word/document.xml')!.asText();
        const joinedText = rawXml.replace(/<[^>]+>/g, '');

        expect(joinedText).not.toContain('{#showTax}');
        expect(joinedText).not.toContain('{/showTax}');
        expect(joinedText).toContain(`Consulting Services, ${ctx.monthName}`);
        expect(joinedText).toContain('German Tax Number:');
        expect(joinedText).toContain('Payment due in full.');
        expect(joinedText).toContain(ctx.conversionNote);
        expect(joinedText).toContain('CORRBIC1');
        if (template !== 'minimal') {
          expect(joinedText).toContain('Subtotal');
          expect(joinedText).toContain('VAT (0%)');
        }
      }
    );
  });
});
