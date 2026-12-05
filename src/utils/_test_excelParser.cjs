const fs = require('fs');
const parserPromise = import('./_excelParser_tmp.mjs');
async function main() {
  const p = await parserPromise;
  const files = ['20557599 2001.xlsx', '20577407 2001.xlsx'];
  for (const f of files) {
    const ab = fs.readFileSync(f).buffer;
    const sliced = ab.slice(ab.byteOffset, ab.byteOffset + ab.byteLength);
    const ds = p.parseSapBomWorkbook(sliced, f);
    console.log(f, JSON.stringify(ds.meta), 'rows', ds.rows.length, 'first', JSON.stringify(ds.rows[0]), 'last', JSON.stringify(ds.rows[ds.rows.length-1]));
  }
  const ab = fs.readFileSync('20557599-2001-801.xlsx').buffer;
  const sliced = ab.slice(ab.byteOffset, ab.byteOffset + ab.byteLength);
  const vc = p.parseVcChecklistWorkbook(sliced, '20557599-2001-801.xlsx');
  console.log('VC', vc.sheetName, 'items', vc.items.length, 'selected', vc.items.filter(x=>x.selected).length, 'subs', JSON.stringify(vc.substitutes));
  console.log('first', JSON.stringify(vc.items[0]), 'last', JSON.stringify(vc.items[vc.items.length-1]));
}
main();
