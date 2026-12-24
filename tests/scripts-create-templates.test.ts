import { describe, it, expect, afterEach } from 'vitest';
import { Packer } from 'docx';
import PizZip from 'pizzip';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  createDefaultTemplate,
  createMinimalTemplate,
  createDetailedTemplate
} from '../scripts/create-templates.js';
import { contextToTemplateData, generateFromTemplate } from '../src/lib/template-generator.js';
import { buildInvoiceContext } from '../src/lib/invoice-builder.js';
import { loadTranslations } from '../src/api/helpers/translations.js';
import type { Client, Provider } from '../src/types.js';

const builders = {
  default: createDefaultTemplate,
  minimal: createMinimalTemplate,
  detailed: createDetailedTemplate
};

const baseProvider: Provider = {
  name: 'Test Provider',
  address: { street: '123 Main St', city: 'Berlin 10115', country: 'Germany' },
  phone: '+49 123 456789',
  email: 'test@example.com',
  bank: { name: 'Test Bank', iban: 'DE12345678901234567890', bic: 'TESTBIC' },
  taxNumber: '123/456/789',
  vatId: 'DE123456789'
};

const baseClient: Client = {
  name: 'Acme Corp',
  address: { street: '456 Business Ave', city: 'New York, NY 10001', country: 'USA' },
  language: 'en',
  invoicePrefix: 'AC',
  nextInvoiceNumber: 5,
  paymentTermsDays: 14,
  service: {
    description: 'Consulting Services',
    billingType: 'hourly',
    rate: 100,
    currency: 'USD'
  },
  taxRate: 0,
  legalText: 'Payment due in full.'
};

describe('create-templates script', () => {
  const tempDirs: string[] = [];

  async function renderTemplate(
    name: keyof typeof builders,
    options: { correspondentBic?: string; showTax?: boolean } = {}
  ): Promise<{ text: string; rowCount: number; monthName: string; conversionNote: string }> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicr-create-tpl-'));
    tempDirs.push(dir);
    const tplPath = path.join(dir, `${name}.docx`);
    const tplBuf = await Packer.toBuffer(builders[name]());
    fs.writeFileSync(tplPath, tplBuf);

    const provider: Provider = options.correspondentBic
      ? { ...baseProvider, bank: { ...baseProvider.bank!, correspondentBic: options.correspondentBic } }
      : baseProvider;
    const clientWithTwoLines: Client = {
      ...baseClient,
      lineItems: [
        { description: 'Consulting Services', quantity: 20, rate: 100, billingType: 'hourly' },
        { description: 'Architecture Review', quantity: 10, rate: 150, billingType: 'hourly' }
      ]
    };
    const ctx = buildInvoiceContext(provider, clientWithTwoLines, loadTranslations('en'), { quantity: 30 });
    ctx.conversionNote = 'Converted: 3500.00 USD = 3150.00 EUR (rate: 1 USD = 0.9000 EUR, as of 2024-03-15).';

    const data = contextToTemplateData(ctx);
    if (options.showTax !== undefined) {
      data.showTax = options.showTax;
    }

    const outBuf = await generateFromTemplate(tplPath, data);
    const rawXml = new PizZip(outBuf).file('word/document.xml')!.asText();
    return {
      text: rawXml.replace(/<[^>]+>/g, ''),
      rowCount: (rawXml.match(/<w:tr\b/g) || []).length,
      monthName: ctx.monthName,
      conversionNote: ctx.conversionNote
    };
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it.each(['default', 'minimal', 'detailed'] as const)(
    'renders aligned placeholders cleanly in %s template',
    async (name) => {
      const withBic = await renderTemplate(name, { correspondentBic: 'CORRBIC1' });
      expect(withBic.text).not.toContain('{#showTax}');
      expect(withBic.text).not.toContain('{/showTax}');
      expect(withBic.text).not.toContain('{#bank.correspondentBic}');
      expect(withBic.text).not.toContain('::');
      expect(withBic.text).not.toContain('VAT (0%) (0%)');
      expect(withBic.text).toContain(`Consulting Services, ${withBic.monthName}`);
      expect(withBic.text).toContain(`Architecture Review, ${withBic.monthName}`);
      expect(withBic.text).toContain('German Tax Number:');
      expect(withBic.text).toContain('Payment due in full.');
      expect(withBic.text).toContain(withBic.conversionNote);
      expect(withBic.text).toContain('CORRBIC1');
      expect(withBic.text).toContain('Correspondent Bank BIC');

      if (name !== 'minimal') {
        expect(withBic.text).toContain('Hours');
        expect(withBic.text).toContain('Subtotal');
        expect(withBic.text).toContain('VAT (0%)');
      }

      const withoutBic = await renderTemplate(name);
      expect(withoutBic.text).not.toContain('Correspondent Bank BIC');
      expect(withoutBic.text).not.toContain('{#bank.correspondentBic}');
    }
  );

  it.each(['default', 'detailed'] as const)(
    'omits subtotal and VAT rows cleanly when showTax is false in %s template',
    async (name) => {
      const shown = await renderTemplate(name, { showTax: true });
      const hidden = await renderTemplate(name, { showTax: false });
      expect(hidden.text).not.toContain('{#showTax}');
      expect(hidden.text).not.toContain('{/showTax}');
      expect(hidden.text).not.toContain('Subtotal');
      expect(hidden.text).not.toContain('VAT (0%)');
      expect(hidden.rowCount).toBe(shown.rowCount - 2);
    }
  );
});
