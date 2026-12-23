import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execSync } from 'child_process';
import { validProvider, validClient } from './api/test-utils.js';

describe('invoicr-email command', () => {
  let tempDir: string;
  let clientDir: string;
  const distPath = path.join(process.cwd(), 'dist', 'commands', 'email.js');

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicr-email-cmd-'));
    clientDir = path.join(tempDir, 'clients', 'test-client');
    fs.mkdirSync(clientDir, { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'provider.json'), JSON.stringify(validProvider));
    fs.writeFileSync(path.join(clientDir, 'customer_data.json'), JSON.stringify(validClient));
    fs.writeFileSync(path.join(clientDir, 'Invoice_TC-1_November_2024.pdf'), 'fake pdf');
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it.each([
    ['corrupt history.json', 'not-json', 'Invalid history.json'],
    [
      'legacy history entry',
      JSON.stringify({
        invoices: [{ invoiceNumber: 'TC-1', date: '2024-11-15', month: 'November 2024', quantity: 10, rate: 100, totalAmount: 1000, currency: 'EUR' }]
      }),
      'lineItems'
    ]
  ])('exits non-zero on %s', (_label, content, expected) => {
    fs.writeFileSync(path.join(clientDir, 'history.json'), content);
    try {
      execSync(`node "${distPath}" test-client`, { encoding: 'utf8', cwd: tempDir, stdio: 'pipe' });
      expect.unreachable('expected non-zero exit');
    } catch (error) {
      const err = error as { status?: number; stderr?: string };
      expect(err.status).not.toBe(0);
      expect(err.stderr).toContain(expected);
    }
  });
});
