#!/usr/bin/env node
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import {
  validateBulkConfig,
  buildInvoiceArgs,
  buildInvoiceCommand,
  formatProgress,
  buildSummaryOutput,
  parseCliArgs,
  resolveQuantityFromHistory,
  BulkConfig
} from './bulk-utils.js';
import {
  getDefaultPaths,
  getClientInfo,
  loadProvider,
  loadHistoryStrict,
  buildHistoricalInvoiceContext,
  sendInvoiceEmails,
  type ClientInfo,
  type GeneratedInvoiceInfo,
  type InvoiceContext,
  type InvoiceHistoryEntry
} from '../lib/index.js';
import { loadTranslations } from '../api/helpers/translations.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Parse command line arguments
const args = process.argv.slice(2);

// Check for help
if (args.includes('--help') || args.includes('-h') || args.length === 0) {
  console.log('Usage: invoicr-bulk <config-file> [options]');
  console.log('       invoicr-bulk client1:qty1 client2:qty2 [...] [options]');
  console.log('');
  console.log('Generate multiple invoices from a config file or CLI arguments');
  console.log('');
  console.log('Options:');
  console.log('  --previous-amount   Use amount from last invoice (omit quantity)');
  console.log('  --dry-run           Preview all invoices without generating');
  console.log('  --month=MM-YYYY     Set billing month for all invoices (CLI mode)');
  console.log('  --email             Create email drafts for all invoices');
  console.log('  --no-batch-email    Send individual emails instead of grouping by recipient');
  console.log('  --test              Send test emails to provider instead of client');
  console.log('  --help, -h          Show this help message');
  console.log('');
  console.log('Email grouping:');
  console.log('  When using --email, invoices for clients with the same email address');
  console.log('  are automatically combined into a single email with multiple attachments.');
  console.log('  Use --no-batch-email to send individual emails for each invoice.');
  console.log('');
  console.log('CLI mode examples:');
  console.log('  invoicr-bulk acme:40 other:10');
  console.log('  invoicr-bulk acme:40 other:10 --month=11-2025 --email');
  console.log('  invoicr-bulk acme other --previous-amount --email');
  console.log('  invoicr-bulk acme:40 --dry-run');
  console.log('');
  console.log('Config file mode examples:');
  console.log('  invoicr-bulk monthly-invoices.json');
  console.log('  invoicr-bulk batch.json --dry-run');
  console.log('');
  console.log('Config file format (JSON):');
  console.log('  {');
  console.log('    "invoices": [');
  console.log('      { "client": "acme-hourly", "quantity": 40 },');
  console.log('      { "client": "acme-daily", "quantity": 5, "month": "10-2025" },');
  console.log('      { "client": "acme-fixed", "quantity": 15000, "email": true }');
  console.log('    ]');
  console.log('  }');
  process.exit(args.length === 0 ? 1 : 0);
}

// Determine mode: file or CLI args
const firstArg = args.find(a => !a.startsWith('--'));
const isFileMode = firstArg && (firstArg.endsWith('.json') || fs.existsSync(firstArg));

let config: BulkConfig;
let isDryRun: boolean;
let previousAmount: boolean;

// Check for batch email flags
const noBatchEmail = args.includes('--no-batch-email');
const isTestMode = args.includes('--test');

if (isFileMode) {
  // File mode
  const configFile = firstArg!;
  isDryRun = args.includes('--dry-run');
  previousAmount = args.includes('--previous-amount');

  const configPath = path.isAbsolute(configFile) ? configFile : path.join(process.cwd(), configFile);

  if (!fs.existsSync(configPath)) {
    console.error(`Error: config file not found: ${configPath}`);
    process.exit(1);
  }

  let configData: unknown;
  try {
    const rawData = fs.readFileSync(configPath, 'utf8');
    configData = JSON.parse(rawData);
  } catch (err) {
    console.error(`Error: failed to parse config file: ${err}`);
    process.exit(1);
  }

  const validationResult = validateBulkConfig(configData);
  if ('errors' in validationResult) {
    for (const error of validationResult.errors) {
      if (error.index >= 0) {
        console.error(`Error: invoice ${error.index + 1}: ${error.message}`);
      } else {
        console.error(`Error: ${error.message}`);
      }
    }
    process.exit(1);
  }

  config = validationResult.config;
} else {
  // CLI args mode
  const parseResult = parseCliArgs(args);
  if ('error' in parseResult) {
    console.error(`Error: ${parseResult.error}`);
    process.exit(1);
  }

  config = parseResult.config;
  isDryRun = parseResult.isDryRun;
  previousAmount = parseResult.previousAmount;
}

// Resolve missing quantities from history if --previous-amount flag is present
if (previousAmount) {
  const paths = getDefaultPaths();
  for (let i = 0; i < config.invoices.length; i++) {
    if (config.invoices[i].quantity === undefined) {
      const result = resolveQuantityFromHistory(config.invoices[i], paths.clients);
      if ('error' in result) {
        console.error(`Error: ${result.error}`);
        process.exit(1);
      }
      config.invoices[i] = result;
    }
  }
} else {
  // Without --previous-amount, enforce that all quantities are specified
  for (let i = 0; i < config.invoices.length; i++) {
    if (config.invoices[i].quantity === undefined) {
      console.error(`Error: invoice ${i + 1} (${config.invoices[i].client}): quantity is required (use --previous-amount flag to use last invoice amount)`);
      process.exit(1);
    }
  }
}

// Check if any invoices need email
const hasEmailFlag = config.invoices.some(inv => inv.email);
const useBatchEmail = hasEmailFlag && !noBatchEmail && !isDryRun;

console.log(`Processing ${config.invoices.length} invoice(s)...`);
if (useBatchEmail) {
  console.log('(batch email mode - invoices will be grouped by recipient)');
}
console.log('');

// Get invoicr command path
const invoicrPath = path.join(__dirname, '..', 'invoice.js');

// Track generated invoices for batch email
interface GeneratedInvoice {
  clientName: string;
  entry: InvoiceHistoryEntry;
  pdfPath: string;
  eInvoicePath?: string;
}
const generatedInvoices: GeneratedInvoice[] = [];

// Process each invoice
let successCount = 0;
let errorCount = 0;

for (let i = 0; i < config.invoices.length; i++) {
  const inv = config.invoices[i];

  console.log(formatProgress(i + 1, config.invoices.length, inv.client, inv.quantity!));

  // Build command - suppress individual emails if batch mode enabled
  const invCopy = { ...inv };
  if (useBatchEmail && inv.email) {
    invCopy.email = false; // Don't send individual emails
  }

  const cmdArgs = buildInvoiceArgs(invCopy, isDryRun);
  const cmd = buildInvoiceCommand(invoicrPath, cmdArgs);

  try {
    execSync(cmd, { stdio: 'inherit', cwd: process.cwd() });

    let tracked = true;
    // Track generated invoice for batch email
    if (useBatchEmail && inv.email) {
      // Load client info to get paths
      const paths = getDefaultPaths();
      const clientInfo = getClientInfo(paths.clients, inv.client);

      if (!clientInfo) {
        console.error(`  Error: Client config not found for ${inv.client}`);
        errorCount++;
        tracked = false;
      } else {
        try {
          const history = loadHistoryStrict(clientInfo.directory);
          const lastInvoice = history.invoices[history.invoices.length - 1];
          if (!lastInvoice) {
            console.error(`  Error: No history entry found for ${inv.client}`);
            errorCount++;
            tracked = false;
          } else if (!lastInvoice.pdfPath) {
            console.error(`  Error: Missing pdfPath in history entry ${lastInvoice.invoiceNumber} for ${inv.client}`);
            errorCount++;
            tracked = false;
          } else {
            generatedInvoices.push({
              clientName: inv.client,
              entry: lastInvoice,
              pdfPath: lastInvoice.pdfPath
            });
          }
        } catch (err) {
          console.error(`  Error: ${err instanceof Error ? err.message : `Could not load history for ${inv.client}`}`);
          errorCount++;
          tracked = false;
        }
      }
    }

    if (tracked) {
      successCount++;
    }

    console.log('');
  } catch {
    errorCount++;
    console.error(`  Error generating invoice for ${inv.client}`);
    console.log('');
  }
}

// Summary
console.log(buildSummaryOutput(successCount, errorCount, isDryRun));

// Send batch emails if enabled
let emailError = 0;
let contextErrors = 0;

if (useBatchEmail && generatedInvoices.length > 0) {
  console.log('\n=== Sending Batch Emails ===\n');

  const paths = getDefaultPaths();
  const provider = loadProvider(paths.provider);

  // Resolve client info for every referenced client, and shape invoices for the
  // shared emailer (grouping + batch vs. single dispatch).
  const clientInfos = new Map<string, ClientInfo>();
  const emailInvoices: GeneratedInvoiceInfo[] = [];

  for (const invoice of generatedInvoices) {
    let clientInfo = clientInfos.get(invoice.clientName);
    if (!clientInfo) {
      const info = getClientInfo(paths.clients, invoice.clientName);
      if (!info) {
        console.error(`✗ ${invoice.clientName}: client not found`);
        contextErrors++;
        continue;
      }
      clientInfo = info;
      clientInfos.set(invoice.clientName, info);
    }

    let context: InvoiceContext;
    try {
      context = buildHistoricalInvoiceContext(
        provider,
        clientInfo.client,
        loadTranslations(clientInfo.client.language),
        invoice.entry
      );
    } catch (err) {
      console.error(`✗ ${invoice.clientName}: ${err instanceof Error ? err.message : String(err)}`);
      contextErrors++;
      continue;
    }

    emailInvoices.push({
      clientName: invoice.clientName,
      clientDisplayName: clientInfo.client.name,
      invoiceNumber: context.invoiceNumber,
      monthName: context.monthName,
      totalAmount: context.totalAmount,
      currency: context.currency,
      pdfPath: invoice.pdfPath,
      eInvoicePath: invoice.eInvoicePath,
      context
    });
  }

  let emailSuccess = 0;
  if (emailInvoices.length > 0) {
    const result = sendInvoiceEmails(
      emailInvoices,
      provider,
      [...clientInfos.values()],
      { isTestMode }
    );
    emailSuccess = result.emailSuccess;
    emailError = result.emailError;
  }

  console.log(`\nEmail summary: ${emailSuccess} sent, ${emailError + contextErrors} failed`);
  if (isTestMode) {
    console.log('(test mode - emails sent to provider)');
  }
}

if (errorCount > 0 || emailError > 0 || contextErrors > 0) {
  process.exit(1);
}
