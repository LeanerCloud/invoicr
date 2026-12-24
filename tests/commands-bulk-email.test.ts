import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { validProvider, validClient } from './api/test-utils.js';

const distPath = path.join(process.cwd(), 'dist', 'commands', 'bulk-email.js');

function run(...args: string[]) {
  return spawnSync('node', [distPath, ...args], { encoding: 'utf8' });
}

describe('invoicr-bulk-email flag validation', () => {
  it.each([
    ['an unknown flag', ['acme', '--dryrun'], /unknown option --dryrun/],
    ['--month without a value', ['acme', '--month'], /--month requires a value/],
    ['--month= with an empty value', ['acme', '--month='], /--month requires a value/],
    ['an invalid month', ['acme', '--month=13-2026'], /Invalid month/],
  ])('exits non-zero for %s', (_label, args, message) => {
    const result = run(...args);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(message);
  });
});

describe('invoicr-bulk-email strict history validation', () => {
  const dirs: string[] = [];

  function makeWorkspace(historyContent: string) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicr-bulk-email-cli-'));
    dirs.push(tempDir);
    const clientDir = path.join(tempDir, 'clients', 'acme');
    fs.mkdirSync(clientDir, { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'provider.json'), JSON.stringify(validProvider));
    fs.writeFileSync(path.join(clientDir, 'customer_data.json'), JSON.stringify(validClient));
    const pdfPath = path.join(clientDir, 'Invoice_TC-1_November_2024.pdf');
    fs.writeFileSync(pdfPath, 'fake pdf');
    fs.writeFileSync(path.join(clientDir, 'history.json'), historyContent);
    return { tempDir, pdfPath };
  }

  afterEach(() => {
    while (dirs.length > 0) {
      fs.rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it('exits 1 with clear stderr on corrupt history.json', () => {
    const { tempDir } = makeWorkspace('{not valid json');
    const result = spawnSync('node', [distPath, 'acme', '--dry-run'], {
      cwd: tempDir,
      encoding: 'utf8'
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Invalid history\.json/);
  });

  it('exits 1 with clear stderr on legacy history entry missing lineItems', () => {
    const { tempDir } = makeWorkspace(JSON.stringify({
      invoices: [{
        invoiceNumber: 'TC-1',
        date: '2024-11-30',
        month: 'November 2024',
        quantity: 40,
        rate: 100,
        totalAmount: 4000,
        currency: 'EUR'
      }]
    }));
    const result = spawnSync('node', [distPath, 'acme', '--dry-run'], {
      cwd: tempDir,
      encoding: 'utf8'
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/lineItems/);
  });
});
