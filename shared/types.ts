export interface BomMeta {
  fileName: string;
  orderItemRaw: string;
  orderNo: string;
  itemNo: string;
  plantInfo: string;
  machineDesc: string;
  baseQty: string;
}

export interface RawBomRow {
  rowIndex: number;
  level: number;
  component: string;
  description: string;
  itemCategory: string;
  size: string;
  qty: number;
  uom: string;
  sapItemNo: string;
}

export interface RawBomDataset {
  meta: BomMeta;
  rows: RawBomRow[];
}

export interface BomTreeNode extends RawBomRow {
  id: string;
  l1Group: string;
  l2Group: string;
  isElectrical: boolean;
  isSNumber: boolean;
  ancestorPath: string[];
  children: BomTreeNode[];
}

export type BomSourceStyle = 'vc-hierarchy' | 'eplan-flat' | 'hybrid';

export interface L2GroupSummary {
  code: string;
  description: string;
  l1Group: string;
  isElectrical: boolean;
  location: string;
  labelZh: string;
  directL3Count: number;
  leafRowCount: number;
  uniqueLeafCount: number;
  sNumberCount: number;
}

export interface ParsedBom {
  meta: BomMeta;
  rows: RawBomRow[];
  tree: BomTreeNode[];
  sourceStyle: BomSourceStyle;
  electricalRowCount: number;
  mechanicalRowCount: number;
  l2Groups: L2GroupSummary[];
}

export interface VcItem {
  rowIndex: number;
  l2Group: string;
  position: string;
  sNumber: string;
  description: string;
  qty: number;
  selected: boolean;
}

export interface SubstituteRule {
  fromMaterial: string;
  toMaterial: string;
  note: string;
  enabled: boolean;
}

export interface VcChecklistData {
  fileName: string;
  sheetName: string;
  items: VcItem[];
  substitutes: SubstituteRule[];
}

export interface SampleBundle {
  bomA: RawBomDataset;
  bomB: RawBomDataset;
  vcList: VcChecklistData;
}

export type MaterialCategory = 'core' | 'terminal' | 'cable' | 'consumable';

export type DiffStatus =
  | 'match'
  | 'moved'
  | 'qty_diff'
  | 'only_a'
  | 'only_b';

export type ComparisonScope = 'electrical' | 'all' | 'mechanical';

export type ComparisonMode = 'global-leaf' | 'group-leaf' | 'kit-aware';

export interface ComparisonOptions {
  scope: ComparisonScope;
  mode: ComparisonMode;
  applySubstitutes: boolean;
  substitutes: SubstituteRule[];
  selectedL2Groups: string[];
}

export interface DiffOccurrence {
  rowIndex: number;
  level: number;
  l1Group: string;
  l2Group: string;
  qty: number;
  uom: string;
  parentSNumber: string;
  ancestorPath: string[];
  originalComponent: string;
}

export interface DiffRow {
  key: string;
  component: string;
  description: string;
  size: string;
  uom: string;
  category: MaterialCategory;
  isKit: boolean;
  status: DiffStatus;
  qtyA: number;
  qtyB: number;
  delta: number;
  /** Group key when mode === 'group-leaf', otherwise primary L2 group(s) */
  groupKey: string;
  groupsA: Record<string, number>;
  groupsB: Record<string, number>;
  occurrencesA: DiffOccurrence[];
  occurrencesB: DiffOccurrence[];
  substituteApplied?: string;
}

export interface GroupComparisonSummary {
  code: string;
  location: string;
  labelZh: string;
  leafRowsA: number;
  leafRowsB: number;
  uniqueA: number;
  uniqueB: number;
  sNumbersA: number;
  sNumbersB: number;
  exactMatchCount: number;
  diffCount: number;
  onlyACount: number;
  onlyBCount: number;
}

export interface DiffSummaryStats {
  totalUnique: number;
  matchCount: number;
  movedCount: number;
  qtyDiffCount: number;
  onlyACount: number;
  onlyBCount: number;
  coreDiffCount: number;
  matchRate: number;
  leafRowsA: number;
  leafRowsB: number;
}

export interface BomComparisonResult {
  options: ComparisonOptions;
  metaA: BomMeta;
  metaB: BomMeta;
  sourceStyleA: BomSourceStyle;
  sourceStyleB: BomSourceStyle;
  summary: DiffSummaryStats;
  groupSummaries: GroupComparisonSummary[];
  rows: DiffRow[];
  sharedKitSNumbers: string[];
}

export interface VcCrossCheckRow {
  vcItem: VcItem;
  inBomA: boolean;
  inBomB: boolean;
  qtyA: number;
  qtyB: number;
  status: 'ok' | 'missing_in_a' | 'extra_unselected_in_a' | 'unselected';
}

export interface VcCrossCheckSummary {
  totalVcItems: number;
  selectedCount: number;
  matchedInBomA: number;
  missingInBomA: number;
  extraUnselectedInBomA: number;
  rows: VcCrossCheckRow[];
}
