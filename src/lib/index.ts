/**
 * Invoicr Core Library
 *
 * This module provides reusable functions for invoice generation
 * that can be used by both the CLI and GUI applications.
 */

// Configuration Management
export {
  getDefaultPaths,
  loadProvider,
  saveProvider,
  loadClient,
  saveClient,
  getClientPath,
  listClients,
  getClientInfo,
  getAllClients,
  clientExists,
  createClient,
  cloneClient,
  type ConfigPaths,
  type ClientInfo,
  type CloneClientOptions
} from './config-manager.js';

// Invoice Building
export {
  calculateTotals,
  buildLineItems,
  buildServiceDescription,
  generateInvoiceNumber,
  getServicePeriod,
  buildInvoiceContext,
  applyCurrencyConversion,
  buildHistoryEntry,
  buildHistoricalInvoiceContext,
  HistoricalInvoiceDataError,
  getDefaultBillingMonth,
  parseMonthArg,
  incrementInvoiceNumber,
  type BuildInvoiceOptions
} from './invoice-builder.js';

// Currency Conversion
export {
  getExchangeRate,
  formatConversionNote,
  type ExchangeRate
} from './exchange-rate.js';

// Document Generation
export {
  generateDocx,
  convertToPdf,
  generateDocuments,
  generateOutputPaths,
  type GeneratedDocument,
  type GeneratedPDF
} from './document-generator.js';

// PDF Conversion
export {
  detectPdfConverter,
  convertDocxToPdf,
  type PdfConverter
} from './pdf-converter.js';

// History Management
export {
  getHistoryPath,
  loadHistory,
  loadHistoryStrict,
  saveHistory,
  addHistoryEntry,
  getLastInvoice,
  getInvoiceByNumber,
  getInvoicesByMonth,
  getInvoicesByYear,
  getTotalRevenue,
  getInvoiceCount,
  hasHistory,
  deleteInvoice,
  clearHistory,
  findInvoiceAttachments,
  matchHistoryEntryByPdf,
  findHistoryEntryByPdf,
  type InvoiceHistoryEntry,
  type InvoiceHistory,
  type InvoiceAttachments
} from './history-manager.js';

// Bank Account Resolution
export {
  getProviderBanks,
  resolveBankDetails
} from './bank-utils.js';

// Re-export commonly used types and utilities
export type {
  Provider,
  Client,
  BankDetails,
  LabeledBankDetails,
  Translations,
  InvoiceContext,
  ResolvedLineItem,
  ConversionDetails,
  CountryCode,
  EInvoiceFormat,
  EInvoiceConfig
} from '../types.js';

export {
  formatDate,
  formatCurrency,
  getServiceDescription,
  calculateDueDate,
  parseCalendarDate,
  formatLocalISODate
} from '../utils.js';

// Template Generation
export {
  generateInvoiceFromTemplate,
  generateFromTemplate,
  getTemplatePath,
  getBuiltInTemplates,
  isBuiltInTemplate,
  listTemplates,
  contextToTemplateData,
  copyTemplateForEditing,
  deleteCustomTemplate,
  uploadCustomTemplate,
  type TemplateData
} from './template-generator.js';

export { type TemplateName } from './document-generator.js';
export { createEmail, createBatchEmail, type BatchInvoiceInfo, type PreparedEmail } from '../email.js';

// Email grouping utilities
export {
  getPrimaryEmail,
  groupClientsByEmail,
  groupInvoicesByEmail,
  hasSharedEmails,
  getClientsWithSharedEmails,
  type GeneratedInvoiceInfo
} from './email-grouper.js';

// Invoice emailing orchestration (shared by bulk + bulk-email + API)
export {
  sendInvoiceEmails,
  type SendInvoiceEmailsOptions,
  type SendInvoiceEmailsResult,
  type EmailGroupResult
} from './invoice-emailer.js';

// Bulk-email CLI helpers
export {
  parseClientInvoiceSpec,
  normalizeMonthName,
  selectInvoice,
  type ClientInvoiceSpec,
  type InvoiceSelection,
  type InvoiceSelectionErrorReason
} from './bulk-email-utils.js';

// E-invoice support
export * from '../einvoice/index.js';
