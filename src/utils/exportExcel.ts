import * as XLSX from 'xlsx';

export type ExcelColumnFormat = 'text' | 'int' | 'decimal' | 'currency' | 'percent';

export interface ExcelSheetSpec {
  name: string;
  title?: string;
  subtitle?: string;
  headers: string[];
  rows: Array<Array<string | number | null | undefined>>;
  summaryRow?: Array<string | number | null | undefined>;
  columnFormats?: ExcelColumnFormat[];
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').trim();
  return (cleaned || 'Sheet').slice(0, 31);
}

function formatNumFmt(fmt?: ExcelColumnFormat): string | undefined {
  switch (fmt) {
    case 'int':
      return '#,##0';
    case 'decimal':
      return '#,##0.00';
    case 'currency':
      return '"Rp "#,##0';
    case 'percent':
      return '0.0"%"';
    case 'text':
      return '@';
    default:
      return undefined;
  }
}

/**
 * Menghasilkan file Excel (.xlsx) asli dengan kolom terpisah rapi, lebar kolom
 * otomatis, format angka/rupiah, dan NIK terlindungi sebagai teks.
 */
export function downloadExcelWorkbook(filename: string, sheets: ExcelSheetSpec[]) {
  const wb = XLSX.utils.book_new();

  for (const spec of sheets) {
    const aoa: Array<Array<string | number>> = [];
    const merges: XLSX.Range[] = [];
    const colCount = Math.max(spec.headers.length, 1);

    let headerRowIdx = 0;
    if (spec.title) {
      aoa.push([spec.title, ...Array(colCount - 1).fill('')]);
      if (colCount > 1) {
        merges.push({ s: { r: aoa.length - 1, c: 0 }, e: { r: aoa.length - 1, c: colCount - 1 } });
      }
      headerRowIdx++;
    }
    if (spec.subtitle) {
      aoa.push([spec.subtitle, ...Array(colCount - 1).fill('')]);
      if (colCount > 1) {
        merges.push({ s: { r: aoa.length - 1, c: 0 }, e: { r: aoa.length - 1, c: colCount - 1 } });
      }
      headerRowIdx++;
    }
    if (spec.title || spec.subtitle) {
      aoa.push(Array(colCount).fill(''));
      headerRowIdx++;
    }

    aoa.push(spec.headers);

    const dataStartRowIdx = aoa.length;
    for (const row of spec.rows) {
      aoa.push(
        Array.from({ length: colCount }, (_, c) => {
          const val = row[c];
          if (val === null || val === undefined) return '';
          if (spec.columnFormats?.[c] === 'text') return String(val);
          return val;
        })
      );
    }

    const summaryRowIdx = spec.summaryRow ? aoa.length : -1;
    if (spec.summaryRow) {
      aoa.push(
        Array.from({ length: colCount }, (_, c) => {
          const val = spec.summaryRow?.[c];
          return val === null || val === undefined ? '' : val;
        })
      );
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    if (merges.length > 0) {
      ws['!merges'] = merges;
    }

    // Apply proper cell types & number formats on data + summary rows
    const endRowIdx = summaryRowIdx >= 0 ? summaryRowIdx : aoa.length - 1;
    for (let r = dataStartRowIdx; r <= endRowIdx; r++) {
      for (let c = 0; c < colCount; c++) {
        const ref = XLSX.utils.encode_cell({ r, c });
        const cell = ws[ref];
        if (!cell) continue;
        const colFmt = spec.columnFormats?.[c];

        if (colFmt === 'text' || (typeof cell.v === 'string' && /^\d{12,}$/.test(cell.v))) {
          cell.t = 's';
          cell.v = String(cell.v);
          cell.z = '@';
        } else if (typeof cell.v === 'number') {
          cell.t = 'n';
          const numFmt = formatNumFmt(colFmt);
          if (numFmt) cell.z = numFmt;
        }
      }
    }

    // Auto-calculate generous column widths so Excel never truncates or shows ###
    const colWidths: XLSX.ColInfo[] = Array.from({ length: colCount }, (_, c) => {
      let maxLen = String(spec.headers[c] || '').length;
      const sampleRows = [...spec.rows];
      if (spec.summaryRow) sampleRows.push(spec.summaryRow);
      for (const row of sampleRows) {
        const raw = row[c];
        if (raw === null || raw === undefined) continue;
        const colFmt = spec.columnFormats?.[c];
        let approx = String(raw).length;
        if (typeof raw === 'number') {
          const formatted = Math.round(raw).toLocaleString('id-ID');
          approx = colFmt === 'currency' ? formatted.length + 4 : formatted.length + 1;
          if (colFmt === 'percent') approx += 2;
        }
        if (approx > maxLen) maxLen = approx;
      }
      return { wch: Math.min(48, Math.max(11, maxLen + 3)) };
    });
    ws['!cols'] = colWidths;

    // Row heights for breathing room
    const rowHeights: XLSX.RowInfo[] = [];
    for (let r = 0; r < aoa.length; r++) {
      if (r === 0 && spec.title) {
        rowHeights.push({ hpt: 24 });
      } else if (r === headerRowIdx) {
        rowHeights.push({ hpt: 22 });
      } else if (r === summaryRowIdx) {
        rowHeights.push({ hpt: 20 });
      } else {
        rowHeights.push({ hpt: 18 });
      }
    }
    ws['!rows'] = rowHeights;

    // Enable AutoFilter on header row when there are data rows
    if (spec.rows.length > 0) {
      const startRef = XLSX.utils.encode_cell({ r: headerRowIdx, c: 0 });
      const endRef = XLSX.utils.encode_cell({
        r: dataStartRowIdx + spec.rows.length - 1,
        c: colCount - 1,
      });
      ws['!autofilter'] = { ref: `${startRef}:${endRef}` };
    }

    // Print setup landscape + fit to 1 page wide
    ws['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 } as never;

    XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(spec.name));
  }

  const finalName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, finalName);
}
