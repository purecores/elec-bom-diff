import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  parseSapBomWorkbook,
  parseVcChecklistWorkbook,
} from './excelParser';

function toArrayBuffer(workbook: XLSX.WorkBook): ArrayBuffer {
  const bytes = XLSX.write(workbook, {
    type: 'array',
    bookType: 'xlsx',
  }) as ArrayBuffer;
  return bytes;
}

describe('excelParser (SAP BOM & VC Checklist)', () => {
  it('parses SAP exploded BOM with blank Row 8 and preserves exact 1-based Excel row numbers', () => {
    const aoa: unknown[][] = [
      ['Sales Order /Item', '0020522942 / 002201'],
      ['Plant/Usage/Alt.', '6700 / 3 / 01'],
      ['Description', 'RS-I C4 CONTROL'],
      ['Req. Segment', ''],
      ['Base Qty (PC )', '1.000'],
      ['Reqd Qty (PC )', '1'],
      ['', ''],
      [], // Row 8 completely empty
      [
        'Explosion level',
        'Component number',
        'Object description',
        'Item category',
        'Size/dimensions',
        'Comp. Qty (CUn)',
        'Component UoM',
        'Production relevant',
        'Item Number',
      ],
      ['.1', 'SH31RSI0CC', 'CONTROL', 'L', '', 1, 'PC', 'X', '0010'],
      ['..2', 'E_0471X', 'E_0471X', 'L', '', 1, 'PC', 'X', '0020'],
      ['...3', '851165309', 'ANODIZED PLATE _STAND-ALONE', 'L', '', 1, 'PC', 'X', '0030'],
      ['....4', '851165876', 'CONTROL PANEL B550/H760/T4', 'L', 'B550/H760/T4', 1, 'PC', 'X', '0040'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data');

    const parsed = parseSapBomWorkbook(toArrayBuffer(wb), '20522942 2201.xlsx');
    expect(parsed.meta.orderNo).toBe('20522942');
    expect(parsed.meta.itemNo).toBe('2201');
    expect(parsed.meta.machineDesc).toBe('RS-I C4 CONTROL');
    expect(parsed.rows).toHaveLength(4);
    expect(parsed.rows[0].rowIndex).toBe(10);
    expect(parsed.rows[3].rowIndex).toBe(13);
    expect(parsed.rows[3].component).toBe('851165876');
    expect(parsed.rows[3].qty).toBe(1);
  });

  it('parses VC checklist hidden filter rows and 1:1 substitutes accurately', () => {
    const aoa: unknown[][] = [
      ['', '', '', '', '', 'Electrical Standard'],
      ['Position', '', '', 'Designation', 'Quantity', 'CN'],
      ['', '', 'Material', 'E_0471X', ''],
      [10, 'L', '851165244', 'OPERATING BOX 04711 CN', 1, 'XX'],
      [20, 'L', '851165309', 'ANODIZED PLATE_Adapt', 1, 'XX'],
      [],
      ['', '', '呆滞物料消耗（1:1替换）', ''],
      ['', '', '111537716', '1位继电器 851086005'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!rows'] = [
      {},
      {},
      {},
      { hidden: false },
      { hidden: true },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'RS-X-Beckhoff');

    const vc = parseVcChecklistWorkbook(toArrayBuffer(wb), 'vc-test.xlsx');
    expect(vc.items).toHaveLength(2);
    expect(vc.items[0].selected).toBe(true);
    expect(vc.items[1].selected).toBe(false);
    expect(vc.substitutes).toHaveLength(1);
    expect(vc.substitutes[0].fromMaterial).toBe('111537716');
    expect(vc.substitutes[0].toMaterial).toBe('851086005');
  });
});
