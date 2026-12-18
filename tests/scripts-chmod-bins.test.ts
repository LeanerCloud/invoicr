import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const script = path.resolve(__dirname, '../scripts/chmod-bins.mjs');
const mode = (p: string) => fs.statSync(p).mode & 0o777;

function fixture(bin: Record<string, string>, files: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chmod-bins-'));
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ bin }));
  for (const f of files) fs.writeFileSync(path.join(dir, 'dist', f), '', { mode: 0o644 });
  return dir;
}

describe('chmod-bins script', () => {
  it('makes every bin target executable and nothing else', () => {
    const dir = fixture({ a: 'dist/a.js', b: 'dist/b.js' }, ['a.js', 'b.js', 'other.js']);

    execFileSync('node', [script, dir]);

    expect(mode(path.join(dir, 'dist/a.js'))).toBe(0o755);
    expect(mode(path.join(dir, 'dist/b.js'))).toBe(0o755);
    expect(mode(path.join(dir, 'dist/other.js'))).toBe(0o644);
  });

  it('fails loudly when a bin target is missing', () => {
    const dir = fixture({ a: 'dist/missing.js' }, []);
    expect(() => execFileSync('node', [script, dir], { stdio: 'pipe' })).toThrow();
  });

  it('works when started through a symlink', () => {
    const dir = fixture({ a: 'dist/a.js' }, ['a.js']);
    const link = path.join(dir, 'link.mjs');
    fs.symlinkSync(script, link);

    execFileSync('node', [link, dir]);

    expect(mode(path.join(dir, 'dist/a.js'))).toBe(0o755);
  });
});
