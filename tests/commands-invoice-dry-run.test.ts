import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { validProvider, validClient } from './api/test-utils.js';

const distPath = path.join(process.cwd(), 'dist', 'invoice.js');

describe('invoicr --dry-run preview layout', () => {
  const dirs: string[] = [];

  function makeWorkspace(billingType: 'fixed' | 'hourly', rate: number) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicr-dry-run-'));
    dirs.push(tempDir);
    const clientDir = path.join(tempDir, 'clients', 'acme');
    fs.mkdirSync(clientDir, { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'provider.json'), JSON.stringify(validProvider));
    fs.writeFileSync(path.join(clientDir, 'customer_data.json'), JSON.stringify({
      ...validClient,
      language: 'en',
      taxRate: 0,
      service: {
        description: 'Consulting Services',
        billingType,
        rate,
        currency: 'USD'
      }
    }));
    return { tempDir, clientDir };
  }

  afterEach(() => {
    while (dirs.length > 0) {
      fs.rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it('prints month in description and shows Subtotal and Tax (0%) without creating files', () => {
    const { tempDir, clientDir } = makeWorkspace('fixed', 1000);
    const result = spawnSync('node', [distPath, 'acme', '1000', '--month=03-2026', '--dry-run'], {
      cwd: tempDir,
      encoding: 'utf8'
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Consulting Services, March 2026');
    expect(result.stdout).toContain('Subtotal:');
    expect(result.stdout).toContain('Tax (0%):');
    expect(result.stdout).toContain('Total Amount:');

    const files = fs.readdirSync(clientDir);
    expect(files).toEqual(['customer_data.json']);
  });

  it('prints month, hours, Subtotal, and Tax (0%) for hourly billing', () => {
    const { tempDir, clientDir } = makeWorkspace('hourly', 120);
    const result = spawnSync('node', [distPath, 'acme', '10', '--month=03-2026', '--dry-run'], {
      cwd: tempDir,
      encoding: 'utf8'
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Consulting Services, March 2026');
    expect(result.stdout).toContain('10 hour(s)');
    expect(result.stdout).toContain('Subtotal:');
    expect(result.stdout).toContain('Tax (0%):');
    expect(result.stdout).toContain('Total Amount:');

    expect(fs.readdirSync(clientDir)).toEqual(['customer_data.json']);
  });

  it('fails loudly on corrupt history.json with --previous-amount', () => {
    const { tempDir, clientDir } = makeWorkspace('fixed', 1000);
    const historyPath = path.join(clientDir, 'history.json');
    fs.writeFileSync(historyPath, '{not valid json');

    const result = spawnSync('node', [distPath, 'acme', '--previous-amount'], {
      cwd: tempDir,
      encoding: 'utf8'
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Invalid history\.json/);
    expect(fs.readFileSync(historyPath, 'utf8')).toBe('{not valid json');
  });
});
