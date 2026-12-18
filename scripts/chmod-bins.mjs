#!/usr/bin/env node
/**
 * tsc writes dist files as 0644, and npm does not re-chmod bin targets when a
 * global install is already linked to this directory, so every command fails
 * with "permission denied". Run after the build to mark each bin executable.
 * Usage: node scripts/chmod-bins.mjs [package-dir]  (default: the repo root)
 */
import { chmodSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const pkgDir = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkg = createRequire(join(pkgDir, 'package.json'))('./package.json');
for (const target of Object.values(pkg.bin ?? {})) chmodSync(join(pkgDir, target), 0o755);
