import type { Unit } from './invoice.types.js';

export const UNITS = {
  buc: 'H87',
  ore: 'HUR',
  zile: 'DAY',
  luni: 'MON',
  kg: 'KGM',
  m: 'MTR',
  mp: 'MTK',
  l: 'LTR',
  set: 'SET',
  serviciu: 'C62',
} as const;
export const UNIT_NAMES = Object.keys(UNITS) as Unit[];
export const EU_NON_RO_VAT_SQL_REGEX =
  '^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|SE|SI|SK|XI)[A-Z0-9]+';
