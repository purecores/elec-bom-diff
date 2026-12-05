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

export type NodeConflictState =
  | 'match'
  | 'moved'
  | 'qty_diff'
  | 'only_self'
  | 'group_parent';

export interface AnnotatedBomNode extends BomTreeNode {
  canonicalComponent: string;
  conflictState: NodeConflictState;
  /** Counterpart total qty (same L2 group in group-leaf mode, or whole-scope in global/kit mode) */
  counterpartQty: number;
  /** Own-side aggregated qty for this component */
  selfTotalQty: number;
  /** Exact delta = right - left (or counterpart - self) */
  qtyDelta: number;
  /** Counterpart L2 groups where this component appears (useful when moved across groups) */
  counterpartGroups: Record<string, number>;
  /** Count of descendant leaf/kit nodes with hard conflicts (only_self or qty_diff) */
  subtreeConflictCount: number;
  /** Count of descendant leaf/kit nodes that are moved (same total qty, different L2 group) */
  subtreeMovedCount: number;
  /** Total leaf nodes inside subtree */
  subtreeLeafCount: number;
  /** Substitute rule label if normalized */
  substituteApplied?: string;
  children: AnnotatedBomNode[];
}

export interface AlignedL2Section {
  key: string;
  l1Group: string;
  l2Code: string;
  labelZh: string;
  location: string;
  isElectrical: boolean;
  nodeA: AnnotatedBomNode | null;
  nodeB: AnnotatedBomNode | null;
  conflictCountA: number;
  conflictCountB: number;
  movedCountA: number;
  movedCountB: number;
  totalRowsA: number;
  totalRowsB: number;
}

export interface AlignedHierarchyDiffResult {
  sections: AlignedL2Section[];
  totalConflictsA: number;
  totalConflictsB: number;
  totalMovedA: number;
  totalMovedB: number;
  maxLevel: number;
}

export type ReallocStatus =
  | 'exact_same_group'
  | 'exact_cross_group'
  | 'partial_shortage'
  | 'missing'
  | 'group_parent';

export interface ReallocSourceRef {
  sourceL2: string;
  sourceRowIndex: number;
  allocatedQty: number;
  isCrossGroup: boolean;
  originalComponent: string;
}

export interface ReallocatedBomNode extends BomTreeNode {
  canonicalComponent: string;
  reallocStatus: ReallocStatus;
  needQty: number;
  allocatedQty: number;
  shortageQty: number;
  sources: ReallocSourceRef[];
  substituteApplied?: string;
  /** Rollup stats for parent S-numbers and L2 groups */
  subtreeLeafCount: number;
  subtreeFullMatchCount: number;
  subtreeCrossGroupCount: number;
  subtreeShortageCount: number;
  children: ReallocatedBomNode[];
}

export interface SurplusPoolItem {
  id: string;
  l2Group: string;
  rowIndex: number;
  level: number;
  component: string;
  canonicalComponent: string;
  description: string;
  size: string;
  uom: string;
  originalQty: number;
  surplusQty: number;
  isCompletelyExtra: boolean;
  category: MaterialCategory;
}

export interface ReallocatedL2Section {
  key: string;
  l1Group: string;
  l2Code: string;
  labelZh: string;
  location: string;
  isElectrical: boolean;
  templateNode: ReallocatedBomNode | null;
  surplusItems: SurplusPoolItem[];
  leafCount: number;
  sameGroupFullCount: number;
  crossGroupFullCount: number;
  shortageCount: number;
  surplusCount: number;
}

export interface ReallocationOptions {
  scope: ComparisonScope;
  allowCrossGroup: boolean;
  applySubstitutes: boolean;
  substitutes: SubstituteRule[];
}

export interface ReallocationResult {
  templateSide: 'A' | 'B';
  templateMeta: BomMeta;
  sourceMeta: BomMeta;
  sections: ReallocatedL2Section[];
  summary: {
    totalTemplateLeaves: number;
    sameGroupFullCount: number;
    crossGroupFullCount: number;
    shortageRowCount: number;
    missingRowCount: number;
    surplusItemCount: number;
    fulfillmentRate: number;
  };
}


