/**
 * Invoice Builder
 * Builds invoice context and calculates totals
 */
import { z } from 'zod/v4';
import { Provider, Client, Translations, InvoiceContext, ResolvedLineItem, ConversionDetails } from '../types.js';
import { formatDate, getServiceDescription, calculateDueDate, parseCalendarDate, formatLocalISODate } from '../utils.js';
import { resolveBankDetails } from './bank-utils.js';
import { getExchangeRate, formatConversionNote } from './exchange-rate.js';
import type { InvoiceHistoryEntry } from './history-manager.js';

const AMOUNT_TOLERANCE = 0.01 + 1e-9;
const billingTypeSchema = z.enum(['hourly', 'daily', 'fixed']);
const calendarDateSchema = z.string().refine(v => parseCalendarDate(v) !== null, 'must be a valid calendar date');
const historyEntrySchema = z.object({
  invoiceNumber: z.string().trim().min(1),
  date: calendarDateSchema,
  month: z.string().trim().min(1),
  quantity: z.number().finite(),
  rate: z.number().finite(),
  totalAmount: z.number().finite(),
  currency: z.enum(['EUR', 'USD']),
  billingType: billingTypeSchema.optional(),
  lineItems: z.array(z.object({
    description: z.string(),
    quantity: z.number().finite(),
    rate: z.number().finite(),
    billingType: billingTypeSchema,
    total: z.number().finite()
  })).min(1),
  subtotal: z.number().finite(),
  taxRate: z.number().finite().min(0).max(1),
  taxAmount: z.number().finite(),
  conversion: z.object({
    rate: z.number().finite().positive(),
    date: calendarDateSchema,
    note: z.string().optional()
  }).optional()
});

export class HistoricalInvoiceDataError extends Error {
  constructor(invoiceNumber: string, issues: string[]) {
    super(`Cannot reconstruct invoice ${invoiceNumber || '(unknown)'} from history: ${issues.join('; ')}`);
    this.name = 'HistoricalInvoiceDataError';
  }
}

export interface BuildInvoiceOptions {
  quantity: number;
  billingMonth?: Date;
  lang?: 'de' | 'en';
  /** Override the displayed service period (e.g. "June 16 - 30") for half-month/custom billing periods */
  period?: string;
  /** Override the month/period fragment used in output filenames (defaults to a sanitized monthName/period) */
  filenameSuffix?: string;
}

/**
 * Calculate totals from line items
 */
export function calculateTotals(lineItems: ResolvedLineItem[], taxRate: number): {
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
} {
  const subtotal = lineItems.reduce((sum, item) => sum + item.total, 0);
  const taxAmount = subtotal * taxRate;
  const totalAmount = subtotal + taxAmount;

  return { subtotal, taxAmount, totalAmount };
}

/**
 * Build line items from client configuration
 */
export function buildLineItems(
  client: Client,
  quantity: number,
  lang: 'de' | 'en'
): ResolvedLineItem[] {
  const billingType = client.service.billingType || 'daily';
  const rate = client.service.rate || 0;

  // Multi-line item mode
  if (client.lineItems && client.lineItems.length > 0) {
    return client.lineItems.map(item => ({
      description: getServiceDescription(item.description, lang),
      quantity: item.quantity,
      rate: item.rate,
      billingType: item.billingType,
      total: item.billingType === 'fixed' ? item.quantity : item.quantity * item.rate
    }));
  }

  // Single-service mode
  const itemTotal = billingType === 'fixed' ? quantity : quantity * rate;
  return [{
    description: getServiceDescription(client.service.description, lang),
    quantity,
    rate,
    billingType,
    total: itemTotal
  }];
}

/**
 * Build service description with month
 */
export function buildServiceDescription(
  client: Client,
  monthName: string,
  lang: 'de' | 'en'
): string {
  const baseDescription = getServiceDescription(client.service.description, lang);
  return `${baseDescription}, ${monthName}`;
}

/**
 * Generate invoice number
 */
export function generateInvoiceNumber(client: Client): string {
  return `${client.invoicePrefix}-${client.nextInvoiceNumber}`;
}

/**
 * Calculate service period and month name from billing month
 */
export function getServicePeriod(billingMonth: Date, lang: 'de' | 'en'): {
  servicePeriod: string;
  monthName: string;
} {
  const monthName = billingMonth.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  });

  let servicePeriod: string;
  if (lang === 'de') {
    servicePeriod = billingMonth.toLocaleDateString('de-DE', {
      month: 'short',
      year: 'numeric'
    });
  } else {
    servicePeriod = monthName;
  }

  return { servicePeriod, monthName };
}

/**
 * Build a complete invoice context
 */
export function buildInvoiceContext(
  provider: Provider,
  client: Client,
  translations: Translations,
  options: BuildInvoiceOptions
): InvoiceContext {
  const { quantity, billingMonth = getDefaultBillingMonth(), lang = client.language || 'de', period, filenameSuffix } = options;

  // Calculate dates
  const invoiceDateObj = new Date();
  const invoiceDate = formatDate(invoiceDateObj, lang, client.dateFormat);
  const computed = getServicePeriod(billingMonth, lang);
  const servicePeriod = period || computed.servicePeriod;
  const monthName = period || computed.monthName;

  // Calculate due date if payment terms are set
  let dueDate: string | undefined;
  if (client.paymentTermsDays && client.paymentTermsDays > 0) {
    const dueDateObj = calculateDueDate(invoiceDateObj, client.paymentTermsDays);
    dueDate = formatDate(dueDateObj, lang, client.dateFormat);
  }

  // Build line items and calculate totals
  const lineItems = buildLineItems(client, quantity, lang);
  const taxRate = client.taxRate || 0;
  const { subtotal, taxAmount, totalAmount } = calculateTotals(lineItems, taxRate);

  // Generate invoice number
  const invoiceNumber = generateInvoiceNumber(client);

  // Build service descriptions
  const serviceDescription = buildServiceDescription(client, monthName, lang);
  const emailLang = client.emailLanguage || lang;
  const emailServiceDescription = buildServiceDescription(client, monthName, emailLang);

  // Get bank details
  const bankDetails = resolveBankDetails(client, provider)!;
  const billingType = client.service.billingType || 'daily';
  const currency = client.service.currency || 'EUR';
  const rate = client.service.rate || 0;

  return {
    provider,
    client,
    translations,
    invoiceNumber,
    invoiceDate,
    dueDate,
    servicePeriod,
    monthName,
    filenameSuffix,
    totalAmount,
    quantity,
    rate,
    billingType,
    currency,
    lang,
    serviceDescription,
    emailServiceDescription,
    bankDetails,
    lineItems,
    subtotal,
    taxAmount,
    taxRate
  };
}

/**
 * Convert an invoice context from its billing currency into
 * `service.invoiceCurrency`, using today's exchange rate, whenever
 * `invoiceCurrency` differs from `currency`. No-op otherwise.
 * `service.includeConversion` only controls whether the disclosure line
 * explaining the rate used is added to the invoice.
 */
export async function applyCurrencyConversion(ctx: InvoiceContext): Promise<InvoiceContext> {
  const { service } = ctx.client;
  const targetCurrency = service.invoiceCurrency;

  if (!targetCurrency || targetCurrency === ctx.currency) {
    return ctx;
  }

  const { rate, date } = await getExchangeRate(ctx.currency, targetCurrency);

  // Round each converted line so the displayed lines sum to the subtotal
  const lineItems = ctx.lineItems.map(item => ({
    ...item,
    rate: item.rate * rate,
    total: Math.round(item.total * rate * 100) / 100
  }));
  const totals = calculateTotals(lineItems, ctx.taxRate);

  const conversionNote = service.includeConversion
    ? formatConversionNote(ctx.subtotal, ctx.currency, targetCurrency, rate, date, ctx.lang)
    : undefined;
  const conversion: ConversionDetails = conversionNote ? { rate, date, note: conversionNote } : { rate, date };

  return {
    ...ctx,
    lineItems,
    rate: ctx.rate * rate,
    subtotal: totals.subtotal,
    taxAmount: totals.taxAmount,
    totalAmount: totals.totalAmount,
    currency: targetCurrency,
    conversionNote,
    conversion
  };
}

/**
 * Build a history entry capturing the full monetary breakdown of an invoice context.
 */
export function buildHistoryEntry(
  ctx: InvoiceContext,
  options: { date?: string; pdfPath: string }
): InvoiceHistoryEntry & { pdfPath: string };
export function buildHistoryEntry(
  ctx: InvoiceContext,
  options?: { date?: string; pdfPath?: string }
): InvoiceHistoryEntry;
export function buildHistoryEntry(
  ctx: InvoiceContext,
  options?: { date?: string; pdfPath?: string }
): InvoiceHistoryEntry {
  const rawDate = options?.date ?? ctx.invoiceDate;
  const parsedDate = parseCalendarDate(rawDate);
  if (!parsedDate) {
    throw new HistoricalInvoiceDataError(ctx.invoiceNumber, [`invalid date "${rawDate}"`]);
  }
  const date = formatLocalISODate(parsedDate);

  const entry: InvoiceHistoryEntry = {
    invoiceNumber: ctx.invoiceNumber,
    date,
    month: ctx.monthName,
    quantity: ctx.billingType === 'fixed' ? 1 : ctx.quantity,
    rate: ctx.billingType === 'fixed' ? ctx.totalAmount : ctx.rate,
    totalAmount: ctx.totalAmount,
    currency: ctx.currency,
    billingType: ctx.billingType,
    lineItems: ctx.lineItems.map(item => ({ ...item })),
    subtotal: ctx.subtotal,
    taxRate: ctx.taxRate,
    taxAmount: ctx.taxAmount
  };

  if (options?.pdfPath !== undefined) {
    entry.pdfPath = options.pdfPath;
  }
  if (ctx.conversion !== undefined) {
    entry.conversion = { ...ctx.conversion };
  }

  return entry;
}

/**
 * Rebuild an InvoiceContext solely from persisted monetary history data.
 * Fails loudly with HistoricalInvoiceDataError on legacy or inconsistent entries.
 */
export function buildHistoricalInvoiceContext(
  provider: Provider,
  client: Client,
  translations: Translations,
  entry: InvoiceHistoryEntry
): InvoiceContext {
  const issues: string[] = [];
  const parsed = historyEntrySchema.safeParse(entry);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push(`${issue.path.join('.') || 'entry'}: ${issue.message}`);
    }
  }

  const bankDetails = resolveBankDetails(client, provider);
  if (!bankDetails) {
    issues.push('bankDetails could not be resolved');
  }

  if (!parsed.success || !bankDetails) {
    throw new HistoricalInvoiceDataError(entry?.invoiceNumber, issues);
  }

  const data = parsed.data;
  const lineSum = data.lineItems.reduce((sum, item) => sum + item.total, 0);
  if (Math.abs(lineSum - data.subtotal) > AMOUNT_TOLERANCE) {
    issues.push(`lineItems sum (${lineSum.toFixed(2)}) does not match subtotal (${data.subtotal.toFixed(2)})`);
  }
  const expectedTax = data.subtotal * data.taxRate;
  if (Math.abs(expectedTax - data.taxAmount) > AMOUNT_TOLERANCE) {
    issues.push(`subtotal * taxRate (${expectedTax.toFixed(2)}) does not match taxAmount (${data.taxAmount.toFixed(2)})`);
  }
  const expectedTotal = data.subtotal + data.taxAmount;
  if (Math.abs(expectedTotal - data.totalAmount) > AMOUNT_TOLERANCE) {
    issues.push(`subtotal + taxAmount (${expectedTotal.toFixed(2)}) does not match totalAmount (${data.totalAmount.toFixed(2)})`);
  }
  if (issues.length > 0) {
    throw new HistoricalInvoiceDataError(data.invoiceNumber, issues);
  }

  const parsedDate = parseCalendarDate(data.date)!;
  const lang = client.language || 'de';
  const invoiceDate = formatDate(parsedDate, lang, client.dateFormat);
  const dueDate = client.paymentTermsDays && client.paymentTermsDays > 0
    ? formatDate(calculateDueDate(parsedDate, client.paymentTermsDays), lang, client.dateFormat)
    : undefined;

  let servicePeriod = data.month;
  let monthName = data.month;
  const parsedMonth = /^[A-Za-z]+\s+\d{4}$/.test(data.month)
    ? parseCalendarDate(`1 ${data.month}`)
    : null;
  if (parsedMonth) {
    const computed = getServicePeriod(parsedMonth, lang);
    servicePeriod = computed.servicePeriod;
    monthName = computed.monthName;
  }

  const emailLang = client.emailLanguage || lang;
  return {
    provider,
    client,
    translations,
    invoiceNumber: data.invoiceNumber,
    invoiceDate,
    dueDate,
    servicePeriod,
    monthName,
    totalAmount: data.totalAmount,
    quantity: data.quantity,
    rate: data.rate,
    billingType: data.billingType ?? data.lineItems[0].billingType,
    currency: data.currency,
    lang,
    serviceDescription: buildServiceDescription(client, monthName, lang),
    emailServiceDescription: buildServiceDescription(client, monthName, emailLang),
    bankDetails,
    lineItems: data.lineItems.map(item => ({ ...item })),
    subtotal: data.subtotal,
    taxAmount: data.taxAmount,
    taxRate: data.taxRate,
    ...(data.conversion ? { conversion: { ...data.conversion }, conversionNote: data.conversion.note } : {})
  };
}

/**
 * Get default billing month (previous month)
 */
export function getDefaultBillingMonth(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - 1, 28);
}

/**
 * Parse month argument to Date
 * Supports both YYYY-MM (ISO) and MM-YYYY formats
 */
export function parseMonthArg(monthArg: string): Date {
  const parts = monthArg.split('-');
  let year: number, month: number;

  if (parts[0].length === 4) {
    // YYYY-MM format (ISO)
    year = parseInt(parts[0]);
    month = parseInt(parts[1]) - 1;
  } else {
    // MM-YYYY format (legacy)
    month = parseInt(parts[0]) - 1;
    year = parseInt(parts[1]);
  }

  return new Date(year, month, 28);
}

/**
 * Increment the client's invoice number and return updated client
 */
export function incrementInvoiceNumber(client: Client): Client {
  return {
    ...client,
    nextInvoiceNumber: client.nextInvoiceNumber + 1
  };
}
