/**
 * History Manager
 * Manages invoice history for clients
 */
import * as fs from 'fs';
import * as path from 'path';
import type { ConversionDetails, ResolvedLineItem } from '../types.js';

export interface InvoiceHistoryEntry {
  invoiceNumber: string;
  date: string;
  month: string;
  quantity: number;
  rate: number;
  totalAmount: number;
  currency: string;
  pdfPath?: string;
  billingType?: 'hourly' | 'daily' | 'fixed';
  lineItems?: ResolvedLineItem[];
  subtotal?: number;
  taxRate?: number;
  taxAmount?: number;
  conversion?: ConversionDetails;
}

export interface InvoiceHistory {
  invoices: InvoiceHistoryEntry[];
}

/**
 * Get the path to history.json for a client directory
 */
export function getHistoryPath(clientDir: string): string {
  return path.join(clientDir, 'history.json');
}

/**
 * Load invoice history for a client
 */
export function loadHistory(clientDir: string): InvoiceHistory {
  try {
    return loadHistoryStrict(clientDir);
  } catch {
    return { invoices: [] };
  }
}

/**
 * Load invoice history for a client, throwing on unreadable, corrupt, or malformed files.
 */
export function loadHistoryStrict(clientDir: string): InvoiceHistory {
  const historyPath = getHistoryPath(clientDir);

  if (!fs.existsSync(historyPath)) {
    return { invoices: [] };
  }

  const raw = fs.readFileSync(historyPath, 'utf8');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Invalid history.json in ${clientDir}: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (
    data === null ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    !Array.isArray((data as { invoices?: unknown }).invoices)
  ) {
    throw new Error(`Invalid history.json in ${clientDir}: expected an object with an invoices array`);
  }

  const invoices = (data as { invoices: unknown[] }).invoices;
  for (let i = 0; i < invoices.length; i++) {
    const entry = invoices[i];
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Invalid history.json in ${clientDir}: entry ${i} must be an object`);
    }
    const invoiceNumber = (entry as { invoiceNumber?: unknown }).invoiceNumber;
    if (typeof invoiceNumber !== 'string' || invoiceNumber.trim().length === 0) {
      throw new Error(`Invalid history.json in ${clientDir}: entry ${i} missing non-empty string invoiceNumber`);
    }
  }

  return { invoices: invoices as InvoiceHistoryEntry[] };
}

/**
 * Save invoice history for a client
 */
export function saveHistory(clientDir: string, history: InvoiceHistory): void {
  const historyPath = getHistoryPath(clientDir);
  fs.writeFileSync(historyPath, JSON.stringify(history, null, 2));
}

/**
 * Add an entry to invoice history
 */
export function addHistoryEntry(
  clientDir: string,
  entry: InvoiceHistoryEntry
): InvoiceHistory {
  if (typeof entry.invoiceNumber !== 'string' || entry.invoiceNumber.trim().length === 0) {
    throw new Error(`Invalid history entry in ${clientDir}: missing non-empty string invoiceNumber`);
  }
  const history = loadHistoryStrict(clientDir);
  history.invoices.push(entry);
  saveHistory(clientDir, history);
  return history;
}

/**
 * Get the most recent invoice from history
 */
export function getLastInvoice(clientDir: string): InvoiceHistoryEntry | null {
  const history = loadHistory(clientDir);

  if (history.invoices.length === 0) {
    return null;
  }

  return history.invoices[history.invoices.length - 1];
}

/**
 * Get invoice by invoice number
 */
export function getInvoiceByNumber(
  clientDir: string,
  invoiceNumber: string
): InvoiceHistoryEntry | null {
  const history = loadHistory(clientDir);

  return history.invoices.find(inv => inv.invoiceNumber === invoiceNumber) || null;
}

/**
 * Get invoices by month
 */
export function getInvoicesByMonth(
  clientDir: string,
  month: string
): InvoiceHistoryEntry[] {
  const history = loadHistory(clientDir);

  return history.invoices.filter(inv => inv.month === month);
}

/**
 * Get invoices by year
 */
export function getInvoicesByYear(
  clientDir: string,
  year: number
): InvoiceHistoryEntry[] {
  const history = loadHistory(clientDir);
  const yearStr = year.toString();

  return history.invoices.filter(inv =>
    inv.month.includes(yearStr) || inv.date.includes(yearStr)
  );
}

/**
 * Get total revenue from history
 */
export function getTotalRevenue(clientDir: string, currency?: string): number {
  const history = loadHistory(clientDir);

  return history.invoices
    .filter(inv => !currency || inv.currency === currency)
    .reduce((sum, inv) => sum + inv.totalAmount, 0);
}

/**
 * Get invoice count
 */
export function getInvoiceCount(clientDir: string): number {
  const history = loadHistory(clientDir);
  return history.invoices.length;
}

/**
 * Check if history exists for a client
 */
export function hasHistory(clientDir: string): boolean {
  const historyPath = getHistoryPath(clientDir);
  return fs.existsSync(historyPath);
}

/**
 * Delete a specific invoice from history
 */
export function deleteInvoice(
  clientDir: string,
  invoiceNumber: string
): boolean {
  const history = loadHistory(clientDir);
  const initialLength = history.invoices.length;

  history.invoices = history.invoices.filter(
    inv => inv.invoiceNumber !== invoiceNumber
  );

  if (history.invoices.length < initialLength) {
    saveHistory(clientDir, history);
    return true;
  }

  return false;
}

/**
 * Clear all history for a client
 */
export function clearHistory(clientDir: string): void {
  saveHistory(clientDir, { invoices: [] });
}

export interface InvoiceAttachments {
  /** Absolute PDF path, or null if none could be located. */
  pdfPath: string | null;
  /** Absolute e-invoice XML path, if one exists. */
  eInvoicePath?: string;
}

/**
 * Locate the PDF (and optional e-invoice XML) for an invoice.
 * Prefers `preferredPdfPath` when it still exists, otherwise searches the
 * client directory for a file whose name contains the invoice number bounded
 * by underscores (the `<prefix>_<invoiceNumber>_<month>` naming), so e.g.
 * "SM-1" does not match "SM-15".
 */
export function findInvoiceAttachments(
  clientDir: string,
  invoiceNumber: string,
  preferredPdfPath?: string
): InvoiceAttachments {
  const findByExt = (ext: string): string | undefined => {
    if (!fs.existsSync(clientDir)) return undefined;
    const match = fs.readdirSync(clientDir).find(f => f.endsWith(ext) && filenameHasInvoiceNumber(f, invoiceNumber, ext));
    return match ? path.join(clientDir, match) : undefined;
  };

  let pdfPath: string | null = null;
  if (preferredPdfPath && fs.existsSync(preferredPdfPath)) {
    pdfPath = preferredPdfPath;
  } else {
    pdfPath = findByExt('.pdf') ?? null;
  }

  const eInvoicePath = findByExt('.xml');

  return { pdfPath, eInvoicePath };
}

/**
 * True when `file` embeds `invoiceNumber` bounded by underscores, or as the
 * last segment before `ext`. Anchoring to the extension keeps "SM.-1" from
 * matching a "SM.-1.-1" file, which a bare `_SM.-1.` substring would.
 */
function filenameHasInvoiceNumber(file: string, invoiceNumber: string, ext: string): boolean {
  return file.includes(`_${invoiceNumber}_`) || file.endsWith(`_${invoiceNumber}${ext}`);
}

/**
 * Match a PDF path against loaded history entries by exact `pdfPath` first,
 * then by underscore-bounded invoice number in the filename.
 */
export function matchHistoryEntryByPdf(
  invoices: InvoiceHistoryEntry[],
  pdfPath: string
): InvoiceHistoryEntry | null {
  const exact = invoices.find(inv => inv.pdfPath === pdfPath);
  if (exact) return exact;

  const fileName = path.basename(pdfPath);
  return (
    invoices.find(inv => filenameHasInvoiceNumber(fileName, inv.invoiceNumber, path.extname(fileName))) || null
  );
}

/**
 * Load history and delegate PDF matching to `matchHistoryEntryByPdf`.
 */
export function findHistoryEntryByPdf(
  clientDir: string,
  pdfPath: string
): InvoiceHistoryEntry | null {
  return matchHistoryEntryByPdf(loadHistory(clientDir).invoices, pdfPath);
}
