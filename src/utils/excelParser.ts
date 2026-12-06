import * as XLSX from 'xlsx';
import type {
  BomComparisonResult,
  BomMeta,
  DiffRow,
  RawBomDataset,
  RawBomRow,
  ReallocatedBomNode,
  ReallocationResult,
  SubstituteRule,
  VcChecklistData,
  VcItem,
} from '../../shared/types';

type CellRow = unknown[];
type ExportCell = string | number | boolean;
type ExportRow = ExportCell[];
type ExportRows = ExportRow[];

interface SapColumns {
  level: number;
  component: number;
  description: number;
  itemCategory: number;
  size: number;
  qty: number;
  uom: number;
  itemNo: number;
}

interface SapSheetLayout {
  sheetName: string;
  rows: CellRow[];
  headerRow: number;
  columns: SapColumns;
}

interface VcColumns {
  position: number;
  material: number;
  description: number;
  qty: number;
}

interface VcSheetLayout {
  sheetName: string;
  rows: CellRow[];
  headerRow: number;
  columns: VcColumns;
}

interface VcCandidate extends VcSheetLayout {
  itemCount: number;
  hiddenCount: number;
  substituteCount: number;
}

const EMPTY_SAP_COLUMNS: SapColumns = {
  level: -1,
  component: -1,
  description: -1,
  itemCategory: -1,
  size: -1,
  qty: -1,
  uom: -1,
  itemNo: -1,
};

const DEFAULT_SAP_COLUMNS: SapColumns = {
  level: 0,
  component: 1,
  description: 2,
  itemCategory: 3,
  size: 4,
  qty: 5,
  uom: 6,
  itemNo: 8,
};

function normalizeText(value: string): string {
  return value.replace(/\u00a0/g, ' ').trim();
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  return normalizeText(String(value));
}

function headerKey(value: unknown): string {
  return cellText(value)
    .toLowerCase()
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ');
}

function rowAt(rows: CellRow[], index: number): CellRow {
  const row = rows[index];
  return Array.isArray(row) ? row : [];
}

function valueAt(row: CellRow, column: number): unknown {
  if (column < 0 || column >= row.length) return '';
  return row[column] ?? '';
}

function textAt(row: CellRow, column: number): string {
  return cellText(valueAt(row, column));
}

function parseNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value === null || value === undefined || value === '') return 0;

  let raw = cellText(value)
    .replace(/%/g, '')
    .replace(/\s/g, '')
    .replace(/'/g, '');
  if (!raw) return 0;

  const comma = raw.lastIndexOf(',');
  const dot = raw.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    if (comma > dot) {
      raw = raw.replace(/\./g, '').replace(',', '.');
    } else {
      raw = raw.replace(/,/g, '');
    }
  } else if (comma >= 0) {
    const parts = raw.split(',');
    if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 3) {
      raw = `${parts[0]}.${parts[1]}`;
    } else {
      raw = raw.replace(/,/g, '');
    }
  }

  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function rowHasValue(row: CellRow, columns: number[]): boolean {
  return columns.some((column) => textAt(row, column) !== '');
}

function parseLevel(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.trunc(value));
  }

  const raw = cellText(value);
  if (!raw) return 0;

  const dotMatch = raw.match(/^[.．。]+/);
  if (dotMatch) return dotMatch[0].length;

  const numberMatch = raw.match(/\d+/);
  if (!numberMatch) return 0;
  return Math.max(0, Number.parseInt(numberMatch[0], 10));
}

function normalizeNumericId(value: unknown): string {
  const raw = cellText(value);
  if (!raw) return '';
  if (!/^\d+$/.test(raw)) return raw;
  const normalized = raw.replace(/^0+/, '');
  return normalized || '0';
}

function normalizeSapItemNo(value: unknown): string {
  const raw = cellText(value);
  if (!raw) return '';
  if (/^\d+$/.test(raw) && raw.length < 4) return raw.padStart(4, '0');
  return raw;
}

function cellFormattedText(
  worksheet: XLSX.WorkSheet,
  rowIndex: number,
  columnIndex: number
): string {
  const address = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex });
  const cell = worksheet[address];
  if (cell && typeof cell.w === 'string' && cell.w.trim()) {
    return normalizeText(cell.w);
  }
  return cell ? cellText(cell.v) : '';
}

function readRows(worksheet: XLSX.WorkSheet): CellRow[] {
  const ref = worksheet['!ref'];
  let range: XLSX.Range | undefined;
  if (ref) {
    const decoded = XLSX.utils.decode_range(ref);
    range = {
      s: { r: 0, c: 0 },
      e: decoded.e,
    };
  }
  return XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: true,
    ...(range ? { range } : {}),
  }) as CellRow[];
}

function openWorkbook(buffer: ArrayBuffer): XLSX.WorkBook {
  const bytes = new Uint8Array(buffer);
  return XLSX.read(bytes, {
    type: 'array',
    cellStyles: true,
    cellDates: false,
  });
}

function findSapColumns(headerRow: CellRow): SapColumns | null {
  const columns: SapColumns = { ...EMPTY_SAP_COLUMNS };
  const keys = headerRow.map((cell) => headerKey(cell));

  const findFirst = (predicate: (value: string) => boolean): number =>
    keys.findIndex((value) => value !== '' && predicate(value));

  const component = findFirst(
    (value) => value.includes('component number') || value === 'component'
  );
  const qty = findFirst(
    (value) =>
      value.includes('comp. qty') ||
      value.includes('component qty') ||
      value === 'qty' ||
      value === 'quantity'
  );

  if (component < 0 || qty < 0) return null;

  columns.component = component;
  columns.qty = qty;
  columns.level = findFirst(
    (value) => value.includes('explosion level') || value === 'level'
  );
  columns.description = findFirst(
    (value) =>
      value.includes('object description') ||
      value.includes('material description') ||
      value === 'description'
  );
  columns.itemCategory = findFirst(
    (value) => value.includes('item category') || value === 'category'
  );
  columns.size = findFirst(
    (value) => value.includes('size/dimensions') || value === 'size'
  );
  columns.uom = findFirst(
    (value) =>
      value.includes('component uom') ||
      value === 'uom' ||
      value.endsWith(' uom')
  );
  columns.itemNo = findFirst((value) => value.includes('item number'));

  const fallbackKeys: Array<keyof SapColumns> = [
    'level',
    'component',
    'description',
    'itemCategory',
    'size',
    'qty',
    'uom',
    'itemNo',
  ];
  for (const key of fallbackKeys) {
    if (columns[key] < 0) columns[key] = DEFAULT_SAP_COLUMNS[key];
  }
  return columns;
}

function findSapSheetLayout(workbook: XLSX.WorkBook): SapSheetLayout {
  let best: SapSheetLayout | null = null;
  let bestDataRows = -1;

  const candidates = [
    ...(workbook.SheetNames.includes('Data') ? ['Data'] : []),
    ...workbook.SheetNames.filter((name) => name !== 'Data'),
  ];

  for (const sheetName of candidates) {
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) continue;
    const rows = readRows(worksheet);
    const scanLimit = Math.min(rows.length, 50);

    for (let rowIndex = 0; rowIndex < scanLimit; rowIndex += 1) {
      const columns = findSapColumns(rowAt(rows, rowIndex));
      if (!columns) continue;

      let dataRows = 0;
      for (let index = rowIndex + 1; index < rows.length; index += 1) {
        const component = textAt(rowAt(rows, index), columns.component);
        if (component && parseLevel(valueAt(rowAt(rows, index), columns.level)) > 0) {
          dataRows += 1;
        }
      }

      if (dataRows > bestDataRows) {
        bestDataRows = dataRows;
        best = { sheetName, rows, headerRow: rowIndex, columns };
      }
      break;
    }
  }

  if (!best || bestDataRows <= 0) {
    throw new Error('SAP BOM header or exploded BOM rows were not found in the workbook.');
  }
  return best;
}

function findMetaValue(
  worksheet: XLSX.WorkSheet,
  rows: CellRow[],
  headerRow: number,
  matcher: (label: string) => boolean,
  fallbackRow: number,
  fallbackColumn = 1
): string {
  for (let rowIndex = 0; rowIndex < headerRow; rowIndex += 1) {
    const label = headerKey(valueAt(rowAt(rows, rowIndex), 0));
    if (label && matcher(label)) {
      return cellFormattedText(worksheet, rowIndex, 1);
    }
  }
  return cellFormattedText(worksheet, fallbackRow, fallbackColumn);
}

function splitOrderItem(orderItemRaw: string): { orderNo: string; itemNo: string } {
  const parts = orderItemRaw.split('/');
  if (parts.length < 2) {
    return { orderNo: normalizeNumericId(parts[0] ?? ''), itemNo: '' };
  }
  return {
    orderNo: normalizeNumericId(parts[0]),
    itemNo: normalizeNumericId(parts.slice(1).join('/')),
  };
}

export function parseSapBomWorkbook(
  buffer: ArrayBuffer,
  fileName: string
): RawBomDataset {
  const workbook = openWorkbook(buffer);
  const layout = findSapSheetLayout(workbook);
  const worksheet = workbook.Sheets[layout.sheetName];
  if (!worksheet) {
    throw new Error(`SAP worksheet "${layout.sheetName}" could not be read.`);
  }

  const orderItemRaw = findMetaValue(
    worksheet,
    layout.rows,
    layout.headerRow,
    (label) => label.includes('sales order'),
    0
  );
  const plantInfo = findMetaValue(
    worksheet,
    layout.rows,
    layout.headerRow,
    (label) => label.includes('plant') || label.includes('usage'),
    1
  );
  const machineDesc = findMetaValue(
    worksheet,
    layout.rows,
    layout.headerRow,
    (label) => label === 'description' || label.includes('machine'),
    2
  );
  const baseQty = findMetaValue(
    worksheet,
    layout.rows,
    layout.headerRow,
    (label) => label.includes('base qty') || label.includes('base quantity'),
    4
  );
  const orderNumbers = splitOrderItem(orderItemRaw);

  const meta: BomMeta = {
    fileName,
    orderItemRaw,
    orderNo: orderNumbers.orderNo,
    itemNo: orderNumbers.itemNo,
    plantInfo,
    machineDesc,
    baseQty,
  };

  const rows: RawBomRow[] = [];
  const columns = layout.columns;

  for (let index = layout.headerRow + 1; index < layout.rows.length; index += 1) {
    const row = rowAt(layout.rows, index);
    if (!rowHasValue(row, [columns.component, columns.qty])) {
      continue;
    }
    const component = textAt(row, columns.component);
    if (!component) continue;

    const level = parseLevel(valueAt(row, columns.level));
    if (level <= 0) continue;

    rows.push({
      rowIndex: index + 1,
      level,
      component,
      description: textAt(row, columns.description),
      itemCategory: textAt(row, columns.itemCategory),
      size: textAt(row, columns.size),
      qty: parseNumber(valueAt(row, columns.qty)),
      uom: textAt(row, columns.uom),
      sapItemNo: normalizeSapItemNo(
        cellFormattedText(worksheet, index, columns.itemNo)
      ),
    });
  }

  if (rows.length === 0) {
    throw new Error(`No exploded BOM rows were found in "${layout.sheetName}".`);
  }
  return { meta, rows };
}

function findVcColumns(headerRow: CellRow, rows: CellRow[], headerIndex: number): VcColumns | null {
  const keys = headerRow.map((cell) => headerKey(cell));
  const position = keys.findIndex((value) => value === 'position');
  const description = keys.findIndex(
    (value) => value === 'designation' || value === 'description'
  );
  const qty = keys.findIndex(
    (value) => value === 'quantity' || value === 'qty'
  );

  if (position < 0 || description < 0 || qty < 0) return null;

  let material = keys.findIndex((value) => value === 'material');
  if (material < 0) {
    const nextRow = rowAt(rows, headerIndex + 1);
    material = nextRow.findIndex((cell) => headerKey(cell) === 'material');
  }
  if (material < 0) material = 2;

  return { position, material, description, qty };
}

function isGroupHeaderRow(row: CellRow, columns: VcColumns): boolean {
  const materialCell = headerKey(valueAt(row, columns.material));
  const descriptionCell = textAt(row, columns.description);
  return (
    (materialCell === 'material' || materialCell === '') &&
    descriptionCell !== '' &&
    headerKey(valueAt(row, columns.position)) === ''
  );
}

function extractGroupCode(description: string): string {
  const match = description.match(/^[A-Za-z][A-Za-z0-9_]*/);
  return match ? match[0] : '';
}

function isMaterialCode(value: string): boolean {
  return /^\d{5,}$/.test(value);
}

function detectVcLayout(
  worksheet: XLSX.WorkSheet,
  sheetName: string
): VcSheetLayout | null {
  const rows = readRows(worksheet);
  const scanLimit = Math.min(rows.length, 15);

  for (let rowIndex = 0; rowIndex < scanLimit; rowIndex += 1) {
    const columns = findVcColumns(rowAt(rows, rowIndex), rows, rowIndex);
    if (columns) return { sheetName, rows, headerRow: rowIndex, columns };
  }
  return null;
}

function isHiddenRow(worksheet: XLSX.WorkSheet, zeroBasedRow: number): boolean {
  return worksheet['!rows']?.[zeroBasedRow]?.hidden === true;
}

function buildVcItems(layout: VcSheetLayout, worksheet: XLSX.WorkSheet): VcItem[] {
  const items: VcItem[] = [];
  let currentGroup = '';

  for (let index = layout.headerRow + 1; index < layout.rows.length; index += 1) {
    const row = rowAt(layout.rows, index);
    if (isGroupHeaderRow(row, layout.columns)) {
      currentGroup = extractGroupCode(textAt(row, layout.columns.description));
      continue;
    }

    const sNumber = textAt(row, layout.columns.material);
    if (!isMaterialCode(sNumber) || !currentGroup) continue;
    if (
      textAt(row, layout.columns.position) === '' ||
      textAt(row, layout.columns.qty) === ''
    ) {
      continue;
    }

    items.push({
      rowIndex: index + 1,
      l2Group: currentGroup,
      position: textAt(row, layout.columns.position),
      sNumber,
      description: textAt(row, layout.columns.description),
      qty: parseNumber(valueAt(row, layout.columns.qty)),
      selected: !isHiddenRow(worksheet, index),
    });
  }
  return items;
}

function isSubstituteMarker(value: string): boolean {
  const normalized = value.toLowerCase();
  return (
    value.includes('替换') ||
    value.includes('替代') ||
    value.includes('互换') ||
    normalized.includes('substitute') ||
    normalized.includes('replacement')
  );
}

function materialTokens(value: string): string[] {
  return value.match(/\d{5,}/g) ?? [];
}

function extractReplacement(
  fromMaterial: string,
  note: string,
  explicitTarget: string
): string {
  const explicitTokens = materialTokens(explicitTarget).filter(
    (token) => token !== fromMaterial
  );
  if (explicitTokens.length > 0) return explicitTokens[explicitTokens.length - 1];

  const noteTokens = materialTokens(note).filter((token) => token !== fromMaterial);
  return noteTokens.length > 0 ? noteTokens[noteTokens.length - 1] : '';
}

function parseSubstitutes(layout: VcSheetLayout): SubstituteRule[] {
  const rules: SubstituteRule[] = [];
  let insideBlock = false;
  let emptyRows = 0;

  for (let index = layout.headerRow + 1; index < layout.rows.length; index += 1) {
    const row = rowAt(layout.rows, index);
    const materialCell = textAt(row, layout.columns.material);
    const descriptionCell = textAt(row, layout.columns.description);
    const explicitTarget = textAt(row, layout.columns.qty);
    const marker = materialCell || descriptionCell;

    if (!insideBlock && isSubstituteMarker(marker)) {
      insideBlock = true;
      emptyRows = 0;
      continue;
    }
    if (!insideBlock) continue;

    if (!materialCell && !descriptionCell) {
      emptyRows += 1;
      if (emptyRows >= 3) break;
      continue;
    }
    emptyRows = 0;

    if (!isMaterialCode(materialCell)) continue;
    const toMaterial = extractReplacement(
      materialCell,
      descriptionCell,
      explicitTarget
    );
    if (!toMaterial || toMaterial === materialCell) continue;

    rules.push({
      fromMaterial: materialCell,
      toMaterial,
      note: descriptionCell,
      enabled: true,
    });
  }
  return rules;
}

function scoreVcCandidate(candidate: VcCandidate, activeTab: number): number {
  void activeTab;
  return (
    candidate.substituteCount * 1000 +
    candidate.itemCount +
    (candidate.hiddenCount > 0 ? 500 : 0)
  );
}

function findActiveTab(workbook: XLSX.WorkBook): number {
  const view = workbook.Workbook?.Views?.[0] as
    | { activeTab?: unknown }
    | undefined;
  const parsed = Number(view?.activeTab);
  return Number.isInteger(parsed) ? parsed : -1;
}

function findVcLayout(workbook: XLSX.WorkBook): {
  layout: VcSheetLayout;
  items: VcItem[];
  substitutes: SubstituteRule[];
} {
  const activeTab = findActiveTab(workbook);
  const candidates: VcCandidate[] = [];

  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) continue;
    const layout = detectVcLayout(worksheet, sheetName);
    if (!layout) continue;

    const items = buildVcItems(layout, worksheet);
    if (items.length === 0) continue;
    const substitutes = parseSubstitutes(layout);
    const hiddenCount = items.filter((item) => !item.selected).length;
    candidates.push({
      ...layout,
      itemCount: items.length,
      hiddenCount,
      substituteCount: substitutes.length,
    });
  }

  if (candidates.length === 0) {
    throw new Error('No VC checklist worksheet with Position / Designation / Quantity columns was found.');
  }

  candidates.sort((a, b) => {
    const activeA = workbook.SheetNames.indexOf(a.sheetName) === activeTab ? 1 : 0;
    const activeB = workbook.SheetNames.indexOf(b.sheetName) === activeTab ? 1 : 0;
    if (activeA !== activeB && (a.substituteCount > 0 || b.substituteCount > 0)) {
      return activeB - activeA;
    }
    const scoreDiff = scoreVcCandidate(b, activeTab) - scoreVcCandidate(a, activeTab);
    if (scoreDiff !== 0) return scoreDiff;
    return workbook.SheetNames.indexOf(a.sheetName) - workbook.SheetNames.indexOf(b.sheetName);
  });

  const selected = candidates[0];
  const worksheet = workbook.Sheets[selected.sheetName];
  if (!worksheet) {
    throw new Error(`VC worksheet "${selected.sheetName}" could not be read.`);
  }

  return {
    layout: selected,
    items: buildVcItems(selected, worksheet),
    substitutes: parseSubstitutes(selected),
  };
}

export function parseVcChecklistWorkbook(
  buffer: ArrayBuffer,
  fileName: string
): VcChecklistData {
  const workbook = openWorkbook(buffer);
  const result = findVcLayout(workbook);
  return {
    fileName,
    sheetName: result.layout.sheetName,
    items: result.items,
    substitutes: result.substitutes,
  };
}

function formatGroups(groups: Record<string, number>): string {
  return Object.entries(groups)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([group, qty]) => `${group}:${qty}`)
    .join(' | ');
}

function formatOccurrences(occurrences: DiffRow['occurrencesA']): string {
  return occurrences
    .map((occurrence) => {
      const path =
        occurrence.ancestorPath.length > 0
          ? occurrence.ancestorPath.join(' > ')
          : '-';
      return `#${occurrence.rowIndex} L${occurrence.level} ${occurrence.l2Group} qty=${occurrence.qty} ${occurrence.uom} path=${path}`;
    })
    .join(' | ');
}

function addExportSheet(
  workbook: XLSX.WorkBook,
  name: string,
  rows: ExportRows,
  widths: number[]
): XLSX.WorkSheet {
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet['!cols'] = widths.map((wch) => ({ wch }));

  if (rows.length > 1 && widths.length > 0) {
    worksheet['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: rows.length - 1, c: widths.length - 1 },
      }),
    };
  }
  if (rows.length > 0) worksheet['!rows'] = [{ hpt: 18 }];

  const headerStyle = {
    fill: { patternType: 'solid', fgColor: { rgb: '1F2937' } },
    font: { bold: true, color: { rgb: 'FFFFFF' } },
    alignment: { vertical: 'center', wrapText: true },
  };
  for (let column = 0; column < widths.length; column += 1) {
    const cell = worksheet[XLSX.utils.encode_cell({ r: 0, c: column })];
    if (cell) cell.s = headerStyle;
  }

  workbook.SheetNames.push(name);
  workbook.Sheets[name] = worksheet;
  return worksheet;
}

function buildSummaryRows(result: BomComparisonResult): ExportRows {
  const { metaA, metaB, options, summary } = result;
  return [
    ['Electrical BOM Diff Summary', '电气 BOM 差异汇总'],
    [],
    ['Field', 'BOM A', 'BOM B'],
    ['File', metaA.fileName, metaB.fileName],
    ['Order No.', metaA.orderNo, metaB.orderNo],
    ['Item No.', metaA.itemNo, metaB.itemNo],
    ['Plant / Usage / Alt.', metaA.plantInfo, metaB.plantInfo],
    ['Machine Description', metaA.machineDesc, metaB.machineDesc],
    ['Base Quantity', metaA.baseQty, metaB.baseQty],
    ['Source Style', result.sourceStyleA, result.sourceStyleB],
    [],
    ['Comparison Setting', 'Value'],
    ['Scope', options.scope],
    ['Mode', options.mode],
    ['Apply 1:1 Substitutes', options.applySubstitutes ? 'Yes' : 'No'],
    ['Substitute Rule Count', options.substitutes.length],
    ['Selected L2 Groups', options.selectedL2Groups.join(', ') || 'All'],
    [],
    ['Metric', 'Value'],
    ['Total Unique Materials', summary.totalUnique],
    ['Exact Match', summary.matchCount],
    ['Moved Across L2 Groups', summary.movedCount],
    ['Quantity Differences', summary.qtyDiffCount],
    ['Only BOM A', summary.onlyACount],
    ['Only BOM B', summary.onlyBCount],
    ['Core Device Differences', summary.coreDiffCount],
    ['Match Rate (%)', summary.matchRate],
    ['Leaf Rows BOM A', summary.leafRowsA],
    ['Leaf Rows BOM B', summary.leafRowsB],
    ['Shared Kit S-Numbers', result.sharedKitSNumbers.join(', ') || '-'],
  ];
}

function buildDiffRows(result: BomComparisonResult): ExportRows {
  const rows: ExportRows = [
    [
      'Status',
      'Category',
      'Is Kit',
      'Component',
      'Description',
      'Size',
      'UoM',
      'Qty A',
      'Qty B',
      'Delta (B-A)',
      'Group Key',
      'Groups A',
      'Groups B',
      'Substitute Applied',
      'Occurrences A',
      'Occurrences B',
    ],
  ];

  for (const row of result.rows) {
    rows.push([
      row.status,
      row.category,
      row.isKit ? 'Yes' : 'No',
      row.component,
      row.description,
      row.size,
      row.uom,
      row.qtyA,
      row.qtyB,
      row.delta,
      row.groupKey,
      formatGroups(row.groupsA),
      formatGroups(row.groupsB),
      row.substituteApplied ?? '',
      formatOccurrences(row.occurrencesA),
      formatOccurrences(row.occurrencesB),
    ]);
  }
  return rows;
}

function buildCoreRows(result: BomComparisonResult): ExportRows {
  const rows: ExportRows = [
    [
      'Status',
      'Component',
      'Description',
      'Size',
      'UoM',
      'Qty A',
      'Qty B',
      'Delta (B-A)',
      'Group Key',
      'Groups A',
      'Groups B',
      'Substitute Applied',
    ],
  ];

  for (const row of result.rows) {
    if (row.category !== 'core' || row.status === 'match') continue;
    rows.push([
      row.status,
      row.component,
      row.description,
      row.size,
      row.uom,
      row.qtyA,
      row.qtyB,
      row.delta,
      row.groupKey,
      formatGroups(row.groupsA),
      formatGroups(row.groupsB),
      row.substituteApplied ?? '',
    ]);
  }
  return rows;
}

function buildGroupRows(result: BomComparisonResult): ExportRows {
  const rows: ExportRows = [
    [
      'L2 Group',
      'Location',
      'Label',
      'Leaf Rows A',
      'Leaf Rows B',
      'Unique Materials A',
      'Unique Materials B',
      'S Numbers A',
      'S Numbers B',
      'Exact Match',
      'Different Quantity',
      'Only A',
      'Only B',
      'Total Differences',
    ],
  ];

  for (const group of result.groupSummaries) {
    rows.push([
      group.code,
      group.location,
      group.labelZh,
      group.leafRowsA,
      group.leafRowsB,
      group.uniqueA,
      group.uniqueB,
      group.sNumbersA,
      group.sNumbersB,
      group.exactMatchCount,
      group.diffCount,
      group.onlyACount,
      group.onlyBCount,
      group.diffCount + group.onlyACount + group.onlyBCount,
    ]);
  }
  return rows;
}

export function exportDiffToWorkbook(
  result: BomComparisonResult
): Uint8Array {
  const workbook: XLSX.WorkBook = {
    SheetNames: [],
    Sheets: {},
    Props: {
      Title: 'Electrical BOM Diff Report',
      Subject: `${result.metaA.orderNo || 'A'} vs ${result.metaB.orderNo || 'B'}`,
      Author: 'ElecBOM Diff Studio',
    },
    Workbook: { Views: [{ RTL: false }] },
  };

  addExportSheet(workbook, 'Summary', buildSummaryRows(result), [28, 38, 38]);
  addExportSheet(workbook, 'Electrical Diff', buildDiffRows(result), [
    12, 12, 8, 18, 42, 24, 8, 10, 10, 10, 24, 30, 30, 24, 80, 80,
  ]);
  addExportSheet(workbook, 'Core Devices', buildCoreRows(result), [
    12, 18, 44, 24, 8, 10, 10, 10, 24, 30, 30, 24,
  ]);
  addExportSheet(workbook, 'Group Matrix', buildGroupRows(result), [
    18, 18, 24, 12, 12, 16, 16, 10, 10, 12, 14, 10, 10, 14,
  ]);

  const output = XLSX.write(workbook, {
    type: 'array',
    bookType: 'xlsx',
    cellStyles: true,
    compression: true,
  });
  return new Uint8Array(output as ArrayBuffer);
}

export function exportReallocatedWorkbook(
  result: ReallocationResult
): Uint8Array {
  const treeRows: ExportRows = [
    [
      'L2 Group',
      'Location',
      'Level',
      'Component / S-Number',
      'Description',
      'UoM',
      'Template (VC) Qty',
      'Reallocated (Source) Qty',
      'Delta',
      'Allocation Status',
      'Source L2 / Row Provenance',
      'Template Row',
    ],
  ];

  const shortageRows: ExportRows = [
    [
      'L2 Group',
      'Parent S-Number',
      'Component',
      'Description',
      'UoM',
      'Template Qty',
      'Allocated Qty',
      'Shortage',
      'Status',
      'Template Row',
    ],
  ];

  const surplusRows: ExportRows = [
    [
      'Source L2 Group',
      'Component',
      'Description',
      'UoM',
      'Original Qty',
      'Surplus Qty',
      'Type',
      'Category',
      'Source Row',
    ],
  ];

  const statusText: Record<ReallocatedBomNode['reallocStatus'], string> = {
    exact_same_group: 'Same-group full match',
    exact_cross_group: 'Cross-group reallocated match',
    partial_shortage: 'Partial shortage',
    missing: 'Missing in source',
    group_parent: 'Parent S-number / Group',
  };

  const walk = (
    node: ReallocatedBomNode,
    l2Code: string,
    location: string,
    s3Code: string
  ) => {
    const isLeaf = node.level >= 3 && node.children.length === 0;
    const curS3 = node.level === 3 ? node.component : s3Code;
    const provenance = node.sources
      .map(
        (s) =>
          `${s.sourceL2}:R${s.sourceRowIndex}(${s.allocatedQty}${s.isCrossGroup ? ' cross' : ''})`
      )
      .join(' + ');

    treeRows.push([
      l2Code,
      location,
      `${'.'.repeat(Math.min(node.level, 7))}${node.level}`,
      node.component,
      node.description,
      node.uom,
      node.qty,
      isLeaf ? node.allocatedQty : '',
      isLeaf ? node.allocatedQty - node.needQty : '',
      statusText[node.reallocStatus],
      isLeaf
        ? provenance
        : `${node.subtreeFullMatchCount}/${node.subtreeLeafCount} matched (${node.subtreeShortageCount} short)`,
      node.rowIndex,
    ]);

    if (
      isLeaf &&
      (node.reallocStatus === 'missing' ||
        node.reallocStatus === 'partial_shortage')
    ) {
      shortageRows.push([
        l2Code,
        curS3,
        node.component,
        node.description,
        node.uom,
        node.needQty,
        node.allocatedQty,
        -node.shortageQty,
        statusText[node.reallocStatus],
        node.rowIndex,
      ]);
    }

    for (const ch of node.children) {
      walk(ch, l2Code, location, curS3);
    }
  };

  for (const sec of result.sections) {
    if (sec.templateNode) {
      walk(sec.templateNode, sec.l2Code, sec.location, '');
    }
    for (const s of sec.surplusItems) {
      treeRows.push([
        sec.l2Code,
        sec.location,
        '+SURPLUS',
        s.component,
        s.description,
        s.uom,
        0,
        s.surplusQty,
        s.surplusQty,
        s.isCompletelyExtra ? 'Only in source (Extra)' : 'Source surplus qty',
        `${s.l2Group}:R${s.rowIndex} (orig ${s.originalQty})`,
        '',
      ]);
      surplusRows.push([
        s.l2Group,
        s.component,
        s.description,
        s.uom,
        s.originalQty,
        s.surplusQty,
        s.isCompletelyExtra ? 'Only in source' : 'Surplus remainder',
        s.category,
        s.rowIndex,
      ]);
    }
  }

  const workbook: XLSX.WorkBook = {
    SheetNames: [],
    Sheets: {},
    Props: {
      Title: 'VC-Reallocated Electrical BOM Comparison',
      Subject: `${result.templateMeta.orderNo || 'Template'} vs ${result.sourceMeta.orderNo || 'Source'}`,
      Author: 'ElecBOM Diff Studio',
    },
    Workbook: { Views: [{ RTL: false }] },
  };

  addExportSheet(workbook, 'VC Reallocated Tree', treeRows, [
    14, 12, 10, 18, 42, 7, 15, 18, 10, 26, 36, 12,
  ]);
  addExportSheet(workbook, 'Shortages & Missing', shortageRows, [
    14, 16, 16, 42, 7, 14, 14, 12, 22, 12,
  ]);
  addExportSheet(workbook, 'Source Surplus', surplusRows, [
    16, 16, 42, 7, 14, 14, 20, 14, 12,
  ]);

  const output = XLSX.write(workbook, {
    type: 'array',
    bookType: 'xlsx',
    cellStyles: true,
    compression: true,
  });
  return new Uint8Array(output as ArrayBuffer);
}
