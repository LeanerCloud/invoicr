/**
 * File operation routes - open file, email invoice
 */

import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import type { ApiRequest, ApiResponse, ServerContext } from '../types.js';
import {
  loadProvider,
  getClientInfo,
  buildHistoricalInvoiceContext,
  HistoricalInvoiceDataError,
  loadHistoryStrict,
  matchHistoryEntryByPdf,
  sendInvoiceEmails,
  type ClientInfo,
  type GeneratedInvoiceInfo,
  type InvoiceContext,
  type Provider
} from '../../lib/index.js';
import { createEmail } from '../../email.js';
import { loadTranslations } from '../helpers/translations.js';

type HistoricalResolution =
  | { ok: true; context: InvoiceContext }
  | { ok: false; status: 400 | 404; error: string };

function resolveHistoricalInvoice(
  provider: Provider,
  clientInfo: ClientInfo,
  pdfPath: string
): HistoricalResolution {
  let history;
  try {
    history = loadHistoryStrict(clientInfo.directory);
  } catch (err) {
    return {
      ok: false,
      status: 400,
      error: err instanceof Error ? err.message : 'Invalid history.json'
    };
  }

  const entry = matchHistoryEntryByPdf(history.invoices, pdfPath);
  if (!entry) {
    return {
      ok: false,
      status: 404,
      error: `No history entry found for PDF '${path.basename(pdfPath)}'`
    };
  }

  const translations = loadTranslations(clientInfo.client.language);
  try {
    const context = buildHistoricalInvoiceContext(provider, clientInfo.client, translations, entry);
    return { ok: true, context };
  } catch (err) {
    if (err instanceof HistoricalInvoiceDataError) {
      return { ok: false, status: 400, error: err.message };
    }
    throw err;
  }
}

export function openFile() {
  return async (req: ApiRequest, res: ApiResponse): Promise<void> => {
    const { filePath } = req.body;

    if (!filePath) {
      res.error('filePath is required', 400);
      return;
    }

    if (!fs.existsSync(filePath)) {
      res.error('File not found', 404);
      return;
    }

    try {
      // Use macOS 'open' command to open in default app (Preview for PDF)
      execSync(`open "${filePath}"`);
      res.json({ success: true });
    } catch (err) {
      res.error('Failed to open file', 500);
    }
  };
}

export function emailInvoice(ctx: ServerContext) {
  return async (req: ApiRequest, res: ApiResponse): Promise<void> => {
    const { persona } = req.params!;
    const paths = ctx.getPersonaPaths(persona);
    const { clientName, pdfPath, eInvoicePath, testMode = false } = req.body;

    if (!clientName || !pdfPath) {
      res.error('clientName and pdfPath are required', 400);
      return;
    }

    if (!fs.existsSync(pdfPath)) {
      res.error('PDF file not found', 404);
      return;
    }

    // Build attachments array
    const attachments = [pdfPath];
    if (eInvoicePath && fs.existsSync(eInvoicePath)) {
      attachments.push(eInvoicePath);
    }

    // Load configs
    const provider = loadProvider(paths.provider);
    const clientInfo = getClientInfo(paths.clients, clientName);

    if (!clientInfo) {
      res.error(`Client '${clientName}' not found`, 404);
      return;
    }

    const resolved = resolveHistoricalInvoice(provider, clientInfo, pdfPath);
    if (!resolved.ok) {
      res.error(resolved.error, resolved.status);
      return;
    }

    try {
      createEmail(resolved.context, attachments, testMode);
      res.json({ success: true, message: 'Email draft created in Mail.app' });
    } catch (err) {
      res.error('Failed to create email draft', 500);
    }
  };
}

/**
 * Send batch email with multiple invoices attached
 * Automatically groups invoices by recipient email if not already grouped
 */
export function batchEmailInvoices(ctx: ServerContext) {
  return async (req: ApiRequest, res: ApiResponse): Promise<void> => {
    const { persona } = req.params!;
    const paths = ctx.getPersonaPaths(persona);
    const { invoices, testMode = false } = req.body;

    if (!invoices || !Array.isArray(invoices) || invoices.length === 0) {
      res.error('invoices array is required and must not be empty', 400);
      return;
    }

    // Validate input and resolve each invoice's data from history.
    const provider = loadProvider(paths.provider);
    const clientInfos = new Map<string, ClientInfo>();
    const emailInvoices: GeneratedInvoiceInfo[] = [];

    for (const invoice of invoices) {
      const { clientName, pdfPath, eInvoicePath } = invoice;

      if (!clientName || !pdfPath) {
        res.error(`Each invoice must have clientName and pdfPath`, 400);
        return;
      }

      if (!fs.existsSync(pdfPath)) {
        res.error(`PDF file not found: ${pdfPath}`, 404);
        return;
      }

      const clientInfo = getClientInfo(paths.clients, clientName);
      if (!clientInfo) {
        res.error(`Client '${clientName}' not found`, 404);
        return;
      }

      if (!clientInfo.client.email?.to?.length) {
        res.error(`Client '${clientName}' has no email configured`, 400);
        return;
      }

      clientInfos.set(clientName, clientInfo);

      const resolved = resolveHistoricalInvoice(provider, clientInfo, pdfPath);
      if (!resolved.ok) {
        res.error(resolved.error, resolved.status);
        return;
      }

      const { context } = resolved;
      emailInvoices.push({
        clientName,
        clientDisplayName: clientInfo.client.name,
        invoiceNumber: context.invoiceNumber,
        monthName: context.monthName,
        totalAmount: context.totalAmount,
        currency: context.currency,
        pdfPath,
        eInvoicePath: eInvoicePath && fs.existsSync(eInvoicePath) ? eInvoicePath : undefined,
        context
      });
    }

    // Group by recipient and send (shared with the CLI).
    const { groups } = sendInvoiceEmails(emailInvoices, provider, [...clientInfos.values()], {
      isTestMode: testMode
    });

    const results = groups.map(g => ({
      email: g.email,
      count: g.invoiceNumbers.length,
      success: g.success
    }));

    res.json({
      success: results.every(r => r.success),
      message: `Created ${results.length} email draft(s) with ${invoices.length} invoice(s)`,
      results
    });
  };
}
