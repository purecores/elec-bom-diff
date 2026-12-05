import { readFileSync } from 'fs';
import * as XLSX from 'xlsx';
const s=JSON.parse(readFileSync('shared/sampleData.json','utf8')); const file=s.vcList.fileName; const ab=readFileSync(file); const buf=ab.buffer.slice(ab.byteOffset,ab.byteOffset+ab.byteLength); const wb=XLSX.read(new Uint8Array(buf),{type:'array',cellStyles:true,cellDates:false}); const p=await import('./_excelParser_tmp.mjs'); const vc=p.parseVcChecklistWorkbook(buf,file);
const extra=vc.items.filter(it=>!s.vcList.items.some(x=>x.rowIndex===it.rowIndex));
const missing=s.vcList.items.filter(x=>!vc.items.some(it=>it.rowIndex===x.rowIndex));
console.log('extra',extra.length,JSON.stringify(extra.slice(0,10))); console.log('missing',missing.length,JSON.stringify(missing.slice(0,10)));
console.log('selected',vc.items.filter(x=>x.selected).map(x=>x.rowIndex).sort((a,b)=>a-b));
console.log('snapshot selected',s.vcList.items.filter(x=>x.selected).map(x=>x.rowIndex).sort((a,b)=>a-b));
