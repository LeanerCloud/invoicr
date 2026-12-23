import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { execSync } from 'child_process';

describe('invoicr-einvoice command', () => {
  let tempDir: string;
  let clientDir: string;

  const validProvider = {
    name: 'Test Provider GmbH',
    address: { street: 'Teststraße 1', city: '10115 Berlin' },
    phone: '+49 30 12345678',
    email: 'test@provider.de',
    bank: { name: 'Test Bank', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX' },
    taxNumber: '27/123/45678',
    vatId: 'DE123456789',
    countryCode: 'DE'
  };

  const validClient = {
    name: 'Test Client GmbH',
    address: { street: 'Kundenstraße 2', city: '80331 München' },
    language: 'de',
    invoicePrefix: 'TC',
    nextInvoiceNumber: 2,
    service: { description: 'Consulting', billingType: 'hourly', rate: 100, currency: 'EUR' },
    email: { to: ['client@test.de'] },
    countryCode: 'DE',
    eInvoice: { leitwegId: '991-12345-67' },
    taxRate: 0.19
  };

  const historyData = {
    invoices: [{
      invoiceNumber: 'TC-001',
      date: '2024-11-15',
      month: 'November 2024',
      quantity: 40,
      rate: 100,
      billingType: 'hourly',
      lineItems: [{
        description: 'Consulting',
        quantity: 40,
        rate: 100,
        billingType: 'hourly',
        total: 4000
      }],
      subtotal: 4000,
      taxRate: 0.19,
      taxAmount: 760,
      totalAmount: 4760,
      currency: 'EUR'
    }]
  };

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicr-einvoice-cmd-test-'));
    clientDir = path.join(tempDir, 'clients', 'test-client');
    fs.mkdirSync(clientDir, { recursive: true });

    // Create provider.json
    fs.writeFileSync(
      path.join(tempDir, 'provider.json'),
      JSON.stringify(validProvider, null, 2)
    );

    // Create client config
    fs.writeFileSync(
      path.join(clientDir, 'test-client.json'),
      JSON.stringify(validClient, null, 2)
    );

    // Create history
    fs.writeFileSync(
      path.join(clientDir, 'history.json'),
      JSON.stringify(historyData, null, 2)
    );
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe('--list-formats', () => {
    it('should list available formats', () => {
      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');
      const output = execSync(`node "${distPath}" --list-formats`, {
        encoding: 'utf8',
        cwd: tempDir
      });

      expect(output).toContain('Germany');
      expect(output).toContain('xrechnung');
      expect(output).toContain('zugferd');
      expect(output).toContain('Romania');
      expect(output).toContain('cius-ro');
    });
  });

  describe('--help', () => {
    it('should show help message', () => {
      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');
      const output = execSync(`node "${distPath}" --help`, {
        encoding: 'utf8',
        cwd: tempDir
      });

      expect(output).toContain('invoicr-einvoice');
      expect(output).toContain('--format');
      expect(output).toContain('--validate-only');
    });
  });

  describe('--validate-only', () => {
    it('should validate without generating', () => {
      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');
      const output = execSync(`node "${distPath}" test-client --validate-only`, {
        encoding: 'utf8',
        cwd: tempDir
      });

      expect(output).toContain('Validation passed');
      expect(output).toContain('--validate-only');

      const files = fs.readdirSync(clientDir);
      expect(files.filter(f => f.endsWith('.xml'))).toHaveLength(0);
    });
  });

  describe('missing provider countryCode', () => {
    it('should fail when provider countryCode is missing', () => {
      const providerWithoutCountry = { ...validProvider };
      delete (providerWithoutCountry as any).countryCode;
      fs.writeFileSync(
        path.join(tempDir, 'provider.json'),
        JSON.stringify(providerWithoutCountry, null, 2)
      );

      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');

      try {
        execSync(`node "${distPath}" test-client`, {
          encoding: 'utf8',
          cwd: tempDir,
          stdio: 'pipe'
        });
        // Should not reach here
        expect(true).toBe(false);
      } catch (error) {
        const err = error as { stderr?: string; status?: number };
        expect(err.status).not.toBe(0);
      }
    });
  });

  describe('missing client countryCode', () => {
    it('should fail when client countryCode is missing', () => {
      const clientWithoutCountry = { ...validClient };
      delete (clientWithoutCountry as any).countryCode;
      fs.writeFileSync(
        path.join(clientDir, 'test-client.json'),
        JSON.stringify(clientWithoutCountry, null, 2)
      );

      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');

      try {
        execSync(`node "${distPath}" test-client`, {
          encoding: 'utf8',
          cwd: tempDir,
          stdio: 'pipe'
        });
        expect(true).toBe(false);
      } catch (error) {
        const err = error as { status?: number };
        expect(err.status).not.toBe(0);
      }
    });
  });

  describe('country mismatch', () => {
    it('should fail when provider and client are in different countries', () => {
      const clientWithDifferentCountry = { ...validClient, countryCode: 'US' };
      fs.writeFileSync(
        path.join(clientDir, 'test-client.json'),
        JSON.stringify(clientWithDifferentCountry, null, 2)
      );

      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');

      try {
        execSync(`node "${distPath}" test-client`, {
          encoding: 'utf8',
          cwd: tempDir,
          stdio: 'pipe'
        });
        expect(true).toBe(false);
      } catch (error) {
        const err = error as { status?: number };
        expect(err.status).not.toBe(0);
      }
    });
  });

  describe('no history', () => {
    it('should fail when no invoice history exists', () => {
      // Remove history file
      fs.unlinkSync(path.join(clientDir, 'history.json'));

      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');

      try {
        execSync(`node "${distPath}" test-client`, {
          encoding: 'utf8',
          cwd: tempDir,
          stdio: 'pipe'
        });
        expect(true).toBe(false);
      } catch (error) {
        const err = error as { status?: number };
        expect(err.status).not.toBe(0);
      }
    });
  });

  describe('e-invoice generation', () => {
    it('should generate e-invoice XML', () => {
      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');
      const output = execSync(`node "${distPath}" test-client`, {
        encoding: 'utf8',
        cwd: tempDir
      });

      expect(output).toContain('E-invoice created');
      const xmlFiles = fs.readdirSync(clientDir).filter(f => f.endsWith('.xml'));
      expect(xmlFiles).toHaveLength(1);
    });

    it('should generate e-invoice with specific format', () => {
      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');
      const output = execSync(`node "${distPath}" test-client --format=xrechnung`, {
        encoding: 'utf8',
        cwd: tempDir
      });

      expect(output).toContain('XRECHNUNG');
    });

    it('preserves converted EUR breakdown even when client config changed to USD', () => {
      const mutatedClient = {
        ...validClient,
        taxRate: 0.07,
        service: { ...validClient.service, rate: 999, currency: 'USD' }
      };
      fs.writeFileSync(path.join(clientDir, 'test-client.json'), JSON.stringify(mutatedClient, null, 2));
      fs.writeFileSync(path.join(clientDir, 'history.json'), JSON.stringify({
        invoices: [{
          invoiceNumber: 'TC-001',
          date: '2024-11-15',
          month: 'November 2024',
          quantity: 40,
          rate: 50,
          billingType: 'hourly',
          lineItems: [{ description: 'Consulting', quantity: 40, rate: 50, billingType: 'hourly', total: 2000 }],
          subtotal: 2000,
          taxRate: 0.19,
          taxAmount: 380,
          totalAmount: 2380,
          currency: 'EUR',
          conversion: { rate: 0.5, date: '2024-11-15' }
        }]
      }, null, 2));

      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');
      execSync(`node "${distPath}" test-client --format=xrechnung`, { encoding: 'utf8', cwd: tempDir });

      const xmlFile = fs.readdirSync(clientDir).find(f => f.endsWith('.xml'))!;
      const xml = fs.readFileSync(path.join(clientDir, xmlFile), 'utf8');
      expect(xml).toContain('currencyID="EUR"');
      expect(xml).not.toContain('currencyID="USD"');
      expect(xml).toMatch(/<cbc:LineExtensionAmount[^>]*currencyID="EUR"[^>]*>2000(?:\.00)?<\/cbc:LineExtensionAmount>/);
      expect(xml).toMatch(/<cbc:TaxAmount[^>]*currencyID="EUR"[^>]*>380(?:\.00)?<\/cbc:TaxAmount>/);
      expect(xml).toMatch(/<cbc:PayableAmount[^>]*currencyID="EUR"[^>]*>2380(?:\.00)?<\/cbc:PayableAmount>/);
      expect(xml).toMatch(/<cbc:PriceAmount[^>]*currencyID="EUR"[^>]*>50(?:\.00)?<\/cbc:PriceAmount>/);
      expect(xml).toMatch(/<cbc:Percent>19(?:\.00)?<\/cbc:Percent>/);
      expect(xml).not.toContain('999');
    });

    it('fails loudly on legacy history entry missing monetary breakdown', () => {
      fs.writeFileSync(path.join(clientDir, 'history.json'), JSON.stringify({
        invoices: [{
          invoiceNumber: 'TC-001', date: '2024-11-15', month: 'November 2024',
          quantity: 40, rate: 100, totalAmount: 4760, currency: 'EUR'
        }]
      }, null, 2));
      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');
      try {
        execSync(`node "${distPath}" test-client`, { encoding: 'utf8', cwd: tempDir, stdio: 'pipe' });
        expect.unreachable('expected non-zero exit');
      } catch (error) {
        const err = error as { stderr?: string; status?: number };
        expect(err.status).not.toBe(0);
        expect(err.stderr).toContain('lineItems');
      }
    });

    it('fails loudly on corrupt history.json', () => {
      fs.writeFileSync(path.join(clientDir, 'history.json'), 'not-json');
      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');
      try {
        execSync(`node "${distPath}" test-client`, { encoding: 'utf8', cwd: tempDir, stdio: 'pipe' });
        expect.unreachable('expected non-zero exit');
      } catch (error) {
        const err = error as { stderr?: string; status?: number };
        expect(err.status).not.toBe(0);
        expect(err.stderr).toContain('Invalid history.json');
      }
    });
  });

  describe('missing client', () => {
    it('should fail for non-existent client', () => {
      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');

      try {
        execSync(`node "${distPath}" nonexistent-client`, {
          encoding: 'utf8',
          cwd: tempDir,
          stdio: 'pipe'
        });
        expect(true).toBe(false);
      } catch (error) {
        const err = error as { status?: number };
        expect(err.status).not.toBe(0);
      }
    });
  });

  describe('no arguments', () => {
    it('should show usage when no arguments provided', () => {
      const distPath = path.join(process.cwd(), 'dist', 'commands', 'einvoice.js');

      try {
        execSync(`node "${distPath}"`, {
          encoding: 'utf8',
          cwd: tempDir,
          stdio: 'pipe'
        });
        expect(true).toBe(false);
      } catch (error) {
        const err = error as { stderr?: string; status?: number };
        expect(err.status).not.toBe(0);
        if (err.stderr) {
          expect(err.stderr).toContain('Usage');
        }
      }
    });
  });
});
