import * as XLSX from 'xlsx';
import { READY_BUILDER_HEADERS, READY_VALIDATION_HEADERS } from '../constants';
import type {
  BranchSnapshot,
  OutputTab,
  ReadyBuilderRow,
  ReadyValidationRow,
  ReconOutput,
} from '../types';
import { extractOutboundDateOnly, formatDisplayDate, getTodayCairoIso } from './dateUtils';

/** Strips tabs and line breaks to match quickCopyTabRows_ formatting. */
function cleanTsvCell(value: unknown): string {
  return String(value ?? '')
    .replace(/\t+/g, ' ')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

function normalizeDisplayDateCell(dateVal: string, shipIso: string): string {
  if (shipIso && /^\d{4}-\d{2}-\d{2}$/.test(shipIso.trim())) {
    return formatDisplayDate(shipIso.trim());
  }
  return extractOutboundDateOnly(dateVal);
}

function normalizePickTimestampCell(val: string): string {
  const trimmed = String(val ?? '').trim();
  if (!trimmed) return '';
  if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  const m = /(\d{2}:\d{2}:\d{2})/.exec(trimmed);
  return m ? m[1] : trimmed;
}

export function validationToMatrix(
  rows: ReadyValidationRow[],
  includeHeaders: boolean,
): string[][] {
  const out: string[][] = [];
  if (includeHeaders) out.push([...READY_VALIDATION_HEADERS]);
  for (const r of rows) {
    out.push([
      cleanTsvCell(normalizeDisplayDateCell(r.date, r.shipIso)),
      cleanTsvCell(r.orderId),
      cleanTsvCell(r.asin),
      cleanTsvCell(r.product),
      cleanTsvCell(r.concessionReason),
      cleanTsvCell(r.picker),
    ]);
  }
  return out;
}

export function builderToMatrix(rows: ReadyBuilderRow[], includeHeaders: boolean): string[][] {
  const out: string[][] = [];
  if (includeHeaders) out.push([...READY_BUILDER_HEADERS]);
  for (const r of rows) {
    out.push([
      cleanTsvCell(normalizeDisplayDateCell(r.date, r.shipIso)),
      cleanTsvCell(r.orderId),
      cleanTsvCell(r.asin),
      cleanTsvCell(r.product),
      cleanTsvCell(r.picker),
      cleanTsvCell(extractOutboundDateOnly(r.outbound)),
      cleanTsvCell(normalizePickTimestampCell(r.pickTimestamp)),
      cleanTsvCell(r.pickLocation),
      cleanTsvCell(r.quantity),
    ]);
  }
  return out;
}

export function matrixToTsv(matrix: string[][]): string {
  return matrix.map((row) => row.map(cleanTsvCell).join('\t')).join('\n');
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function matrixToCsv(matrix: string[][]): string {
  // Prefix UTF-8 BOM so Arabic product names render cleanly in Excel
  return '\uFEFF' + matrix.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

/** Copies text to clipboard with textarea fallback for sandboxed iframes. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTabCsv(
  tab: OutputTab,
  branch: string,
  validationRows: ReadyValidationRow[],
  builderRows: ReadyBuilderRow[],
): void {
  const matrix =
    tab === 'validation'
      ? validationToMatrix(validationRows, true)
      : builderToMatrix(builderRows, true);
  const sheetLabel = tab === 'validation' ? 'Ready_Validation' : 'Ready_Builder';
  const filename = `${sheetLabel}_${branch}_${getTodayCairoIso()}.csv`;
  const blob = new Blob([matrixToCsv(matrix)], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename);
}

export function downloadTabXlsx(
  tab: OutputTab,
  branch: string,
  validationRows: ReadyValidationRow[],
  builderRows: ReadyBuilderRow[],
): void {
  const matrix =
    tab === 'validation'
      ? validationToMatrix(validationRows, true)
      : builderToMatrix(builderRows, true);
  const sheetLabel = tab === 'validation' ? 'Ready_Validation' : 'Ready_Builder';
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(matrix);
  // Force text format for Pick Timestamp and Date columns
  ws['!cols'] =
    tab === 'validation'
      ? [{ wch: 14 }, { wch: 22 }, { wch: 14 }, { wch: 34 }, { wch: 26 }, { wch: 16 }]
      : [
          { wch: 14 },
          { wch: 22 },
          { wch: 14 },
          { wch: 34 },
          { wch: 16 },
          { wch: 22 },
          { wch: 16 },
          { wch: 16 },
          { wch: 10 },
        ];
  XLSX.utils.book_append_sheet(wb, ws, sheetLabel);
  const array = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([array], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, `${sheetLabel}_${branch}_${getTodayCairoIso()}.xlsx`);
}

export function downloadCombinedWorkbook(output: ReconOutput, branch: string): void {
  const wb = XLSX.utils.book_new();
  const wsVal = XLSX.utils.aoa_to_sheet(validationToMatrix(output.validation, true));
  wsVal['!cols'] = [{ wch: 14 }, { wch: 22 }, { wch: 14 }, { wch: 34 }, { wch: 26 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsVal, 'Ready_Validation');

  const wsBld = XLSX.utils.aoa_to_sheet(builderToMatrix(output.builder, true));
  wsBld['!cols'] = [
    { wch: 14 },
    { wch: 22 },
    { wch: 14 },
    { wch: 34 },
    { wch: 16 },
    { wch: 22 },
    { wch: 16 },
    { wch: 16 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(wb, wsBld, 'Ready_Builder');

  const array = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([array], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, `Recon_${branch}_${getTodayCairoIso()}.xlsx`);
}

export function downloadSnapshotJson(snapshot: BranchSnapshot): void {
  const json = JSON.stringify(snapshot, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
  triggerBlobDownload(blob, `concession-recon-${snapshot.branch}-${getTodayCairoIso()}.json`);
}
