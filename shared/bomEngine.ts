import {
  getL2GroupInfo,
  isElectricalL2Code,
  RS_GROUP_ORDER,
} from './l2Catalog';
import type {
  AlignedHierarchyDiffResult,
  AlignedL2Section,
  AnnotatedBomNode,
  BomComparisonResult,
  BomSourceStyle,
  BomTreeNode,
  ComparisonOptions,
  DiffOccurrence,
  DiffRow,
  DiffStatus,
  GroupComparisonSummary,
  L2GroupSummary,
  MaterialCategory,
  NodeConflictState,
  ParsedBom,
  RawBomDataset,
  ReallocatedBomNode,
  ReallocatedL2Section,
  ReallocationOptions,
  ReallocationResult,
  ReallocSourceRef,
  SubstituteRule,
  SurplusPoolItem,
  VcChecklistData,
  VcCrossCheckRow,
  VcCrossCheckSummary,
} from './types';

const EPS = 1e-6;

const STATUS_PRIORITY: Record<DiffStatus, number> = {
  only_a: 0,
  only_b: 1,
  qty_diff: 2,
  moved: 3,
  match: 4,
};

const CORE_KEYWORDS = [
  'CONTROL PANEL',
  'OPERATING BOX',
  'SWITCH BOX',
  'FREQUENCY CONTROLLER',
  'POWER-SUPPLY',
  'POWER SUPPLY',
  'MODULE ',
  'PLC',
  'BECKHOFF',
  'RELAY',
  'CONTACTOR',
  'CIRCUIT BREAKER',
  'BREAKER',
  'SENSOR',
  'PROXIMITY',
  'ENCODER',
  'PUSH BUTTON',
  'SELECTOR',
  'SWITCH',
  'LIGHT EMITTING DIODE',
  'LED',
  'LAMP',
  'BUZZER',
  'TRANSFORMER',
  'FILTER',
  'INVERTER',
  'DRIVE',
  'HMI',
  'TOUCH',
  'INTERFACE',
  'FAN',
  'MOTOR',
  'VALVE',
];

const CABLE_KEYWORDS = [
  'CABLE ',
  'WIRE ',
  'PROFINET',
  'INSULATING PLASTIC TUBE',
  'PLASTIC SPIRAL',
  'CABLE DUCT',
  'HOSE',
  'CONDUIT',
];

const CONSUMABLE_KEYWORDS = [
  'DUMMY',
  'END SLEEVE',
  'FERRULE',
  'SCREWED JOINT',
  'SCREWED HOSE',
  'REDUCTION ',
  'LABEL',
  'SIGN',
  'CABLE TIE',
  'SCREW',
  'DISK',
  'NUT',
  'WASHER',
  'PROTECTION',
  'COVERING PLATE',
  'UNMACHINED',
  'SEALING PLATE',
  'SPACER PLATE',
];

const TERMINAL_KEYWORDS = [
  'TERMINAL',
  'DIODE CLAMP',
  'COVER PLATE',
  'DESIGNATION PLATE',
  'ENDWINKEL',
  'MARKER',
  'INSERTION MARKER',
  'PLUG',
  'SOCKET',
  'CONNECTOR',
  'RJ45',
  'CANOPEN',
];

export function classifyMaterialCategory(
  description: string,
  uom: string
): MaterialCategory {
  const upper = description.toUpperCase();
  const unit = uom.trim().toUpperCase();

  if (CORE_KEYWORDS.some((kw) => upper.includes(kw))) {
    return 'core';
  }
  if (unit === 'M' || CABLE_KEYWORDS.some((kw) => upper.includes(kw))) {
    return 'cable';
  }
  if (CONSUMABLE_KEYWORDS.some((kw) => upper.includes(kw))) {
    return 'consumable';
  }
  if (TERMINAL_KEYWORDS.some((kw) => upper.includes(kw))) {
    return 'terminal';
  }
  return 'core';
}

function l2SortWeight(code: string, isElectrical: boolean): [number, number, string] {
  const idx = RS_GROUP_ORDER.indexOf(code);
  if (idx !== -1) return [0, idx, code];
  return [isElectrical ? 1 : 2, 999, code];
}

function compareL2Codes(
  a: { code: string; isElectrical: boolean },
  b: { code: string; isElectrical: boolean }
): number {
  const wa = l2SortWeight(a.code, a.isElectrical);
  const wb = l2SortWeight(b.code, b.isElectrical);
  if (wa[0] !== wb[0]) return wa[0] - wb[0];
  if (wa[1] !== wb[1]) return wa[1] - wb[1];
  return wa[2].localeCompare(wb[2]);
}

export function parseBomDataset(raw: RawBomDataset): ParsedBom {
  const roots: BomTreeNode[] = [];
  const stack: BomTreeNode[] = [];

  for (const row of raw.rows) {
    while (stack.length > 0 && stack[stack.length - 1].level >= row.level) {
      stack.pop();
    }

    const ancestorPath = stack.map((n) => n.component);
    const l1Ancestor = stack.find((n) => n.level === 1);
    const l2Ancestor = stack.find((n) => n.level === 2);

    const l1Group = row.level === 1 ? row.component : (l1Ancestor?.component ?? '');
    const l2Group = row.level === 2 ? row.component : (l2Ancestor?.component ?? '');
    const isElectrical = l2Group ? isElectricalL2Code(l2Group) : false;

    const node: BomTreeNode = {
      ...row,
      id: `r${row.rowIndex}`,
      l1Group,
      l2Group,
      isElectrical,
      isSNumber: false,
      ancestorPath,
      children: [],
    };

    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }

  let electricalRowCount = 0;
  let mechanicalRowCount = 0;
  let elecL3Total = 0;
  let elecL3WithChildren = 0;
  const l2Nodes: BomTreeNode[] = [];

  const finalize = (node: BomTreeNode) => {
    node.isSNumber = node.children.length > 0;
    if (node.level >= 2) {
      if (node.isElectrical) electricalRowCount += 1;
      else mechanicalRowCount += 1;
    }
    if (node.level === 2) {
      l2Nodes.push(node);
    }
    if (node.level === 3 && node.isElectrical) {
      elecL3Total += 1;
      if (node.children.length > 0) elecL3WithChildren += 1;
    }
    for (const child of node.children) {
      finalize(child);
    }
  };
  for (const root of roots) {
    finalize(root);
  }

  let sourceStyle: BomSourceStyle = 'hybrid';
  if (elecL3Total > 0) {
    const ratio = elecL3WithChildren / elecL3Total;
    if (ratio >= 0.4) sourceStyle = 'vc-hierarchy';
    else if (ratio < 0.2) sourceStyle = 'eplan-flat';
  }

  const l2Groups: L2GroupSummary[] = l2Nodes
    .map((node) => {
      let leafRowCount = 0;
      let sNumberCount = 0;
      const uniqueLeaves = new Set<string>();

      const walkDesc = (n: BomTreeNode) => {
        if (n.level >= 3) {
          if (n.children.length === 0) {
            leafRowCount += 1;
            uniqueLeaves.add(n.component);
          } else {
            sNumberCount += 1;
          }
        }
        for (const ch of n.children) walkDesc(ch);
      };
      walkDesc(node);

      const info = getL2GroupInfo(node.component, node.description);
      return {
        code: node.component,
        description: node.description,
        l1Group: node.l1Group,
        isElectrical: node.isElectrical,
        location: info.location,
        labelZh: info.labelZh,
        directL3Count: node.children.length,
        leafRowCount,
        uniqueLeafCount: uniqueLeaves.size,
        sNumberCount,
      };
    })
    .sort((a, b) => compareL2Codes(a, b));

  return {
    meta: raw.meta,
    rows: raw.rows,
    tree: roots,
    sourceStyle,
    electricalRowCount,
    mechanicalRowCount,
    l2Groups,
  };
}

interface ExtractedItem {
  component: string;
  originalComponent: string;
  description: string;
  size: string;
  uom: string;
  qty: number;
  isKit: boolean;
  occurrence: DiffOccurrence;
  substituteApplied?: string;
}

function matchesScope(node: BomTreeNode, options: ComparisonOptions): boolean {
  if (!node.l2Group) return false;
  if (options.scope === 'electrical' && !node.isElectrical) return false;
  if (options.scope === 'mechanical' && node.isElectrical) return false;
  if (
    options.selectedL2Groups.length > 0 &&
    !options.selectedL2Groups.includes(node.l2Group)
  ) {
    return false;
  }
  return true;
}

function collectParentAssemblies(
  roots: BomTreeNode[],
  options: ComparisonOptions
): Set<string> {
  const parents = new Set<string>();
  const walk = (node: BomTreeNode) => {
    if (node.level >= 3 && node.children.length > 0 && matchesScope(node, options)) {
      parents.add(node.component);
    }
    for (const ch of node.children) walk(ch);
  };
  for (const r of roots) walk(r);
  return parents;
}

function buildSubstituteMap(
  rules: SubstituteRule[],
  enabled: boolean
): Map<string, { target: string; note: string }> {
  const map = new Map<string, { target: string; note: string }>();
  if (!enabled) return map;
  for (const r of rules) {
    if (!r.enabled) continue;
    const from = r.fromMaterial.trim();
    const to = r.toMaterial.trim();
    if (!from || !to || from === to) continue;
    map.set(from, { target: to, note: `${from} -> ${to}` });
  }
  return map;
}

function extractItems(
  roots: BomTreeNode[],
  options: ComparisonOptions,
  sharedKits: Set<string>,
  subMap: Map<string, { target: string; note: string }>
): ExtractedItem[] {
  const out: ExtractedItem[] = [];

  const emit = (node: BomTreeNode, isKit: boolean) => {
    const sub = subMap.get(node.component);
    const canonical = sub ? sub.target : node.component;
    const parentSNumber =
      node.ancestorPath.length > 0
        ? node.ancestorPath[node.ancestorPath.length - 1]
        : '';

    out.push({
      component: canonical,
      originalComponent: node.component,
      description: node.description,
      size: node.size,
      uom: node.uom,
      qty: node.qty,
      isKit,
      substituteApplied: sub?.note,
      occurrence: {
        rowIndex: node.rowIndex,
        level: node.level,
        l1Group: node.l1Group,
        l2Group: node.l2Group,
        qty: node.qty,
        uom: node.uom,
        parentSNumber,
        ancestorPath: node.ancestorPath,
        originalComponent: node.component,
      },
    });
  };

  const walk = (node: BomTreeNode) => {
    if (node.level >= 3 && matchesScope(node, options)) {
      if (
        options.mode === 'kit-aware' &&
        node.children.length > 0 &&
        sharedKits.has(node.component)
      ) {
        emit(node, true);
        return;
      }
      if (node.children.length === 0) {
        emit(node, false);
        return;
      }
    }
    for (const ch of node.children) {
      walk(ch);
    }
  };

  for (const r of roots) walk(r);
  return out;
}

function groupMapsEqual(
  a: Record<string, number>,
  b: Record<string, number>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!(k in b) || Math.abs(a[k] - b[k]) > EPS) return false;
  }
  return true;
}

function roundQty(v: number): number {
  return Math.round(v * 10000) / 10000;
}

export function compareBoms(
  bomA: ParsedBom,
  bomB: ParsedBom,
  options: ComparisonOptions
): BomComparisonResult {
  const parentsA = collectParentAssemblies(bomA.tree, options);
  const parentsB = collectParentAssemblies(bomB.tree, options);
  const sharedKitSet = new Set<string>();
  for (const code of parentsA) {
    if (parentsB.has(code)) sharedKitSet.add(code);
  }
  const sharedKitSNumbers = Array.from(sharedKitSet).sort();

  const subMap = buildSubstituteMap(options.substitutes, options.applySubstitutes);
  const itemsA = extractItems(bomA.tree, options, sharedKitSet, subMap);
  const itemsB = extractItems(bomB.tree, options, sharedKitSet, subMap);

  interface Bucket {
    key: string;
    component: string;
    description: string;
    size: string;
    uom: string;
    isKit: boolean;
    groupKey: string;
    qtyA: number;
    qtyB: number;
    groupsA: Record<string, number>;
    groupsB: Record<string, number>;
    occurrencesA: DiffOccurrence[];
    occurrencesB: DiffOccurrence[];
    substituteApplied?: string;
  }

  const buckets = new Map<string, Bucket>();

  const ingest = (items: ExtractedItem[], side: 'A' | 'B') => {
    for (const item of items) {
      const key =
        options.mode === 'group-leaf'
          ? `${item.occurrence.l2Group}::${item.component}`
          : item.component;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          key,
          component: item.component,
          description: item.description,
          size: item.size,
          uom: item.uom,
          isKit: item.isKit,
          groupKey:
            options.mode === 'group-leaf' ? item.occurrence.l2Group : '',
          qtyA: 0,
          qtyB: 0,
          groupsA: {},
          groupsB: {},
          occurrencesA: [],
          occurrencesB: [],
          substituteApplied: item.substituteApplied,
        };
        buckets.set(key, bucket);
      } else {
        if (!bucket.description && item.description) bucket.description = item.description;
        if (!bucket.size && item.size) bucket.size = item.size;
        if (!bucket.uom && item.uom) bucket.uom = item.uom;
        if (item.isKit) bucket.isKit = true;
        if (item.substituteApplied && !bucket.substituteApplied) {
          bucket.substituteApplied = item.substituteApplied;
        }
      }

      if (side === 'A') {
        bucket.qtyA = roundQty(bucket.qtyA + item.qty);
        bucket.groupsA[item.occurrence.l2Group] = roundQty(
          (bucket.groupsA[item.occurrence.l2Group] ?? 0) + item.qty
        );
        bucket.occurrencesA.push(item.occurrence);
      } else {
        bucket.qtyB = roundQty(bucket.qtyB + item.qty);
        bucket.groupsB[item.occurrence.l2Group] = roundQty(
          (bucket.groupsB[item.occurrence.l2Group] ?? 0) + item.qty
        );
        bucket.occurrencesB.push(item.occurrence);
      }
    }
  };

  ingest(itemsA, 'A');
  ingest(itemsB, 'B');

  const rows: DiffRow[] = [];
  for (const b of buckets.values()) {
    let status: DiffStatus;
    if (b.occurrencesB.length === 0) {
      status = 'only_a';
    } else if (b.occurrencesA.length === 0) {
      status = 'only_b';
    } else if (Math.abs(b.qtyA - b.qtyB) > EPS) {
      status = 'qty_diff';
    } else if (
      options.mode !== 'group-leaf' &&
      !groupMapsEqual(b.groupsA, b.groupsB)
    ) {
      status = 'moved';
    } else {
      status = 'match';
    }

    const groupKey =
      options.mode === 'group-leaf'
        ? b.groupKey
        : Array.from(
            new Set([...Object.keys(b.groupsA), ...Object.keys(b.groupsB)])
          )
            .sort()
            .join(', ');

    rows.push({
      key: b.key,
      component: b.component,
      description: b.description,
      size: b.size,
      uom: b.uom,
      category: classifyMaterialCategory(b.description, b.uom),
      isKit: b.isKit,
      status,
      qtyA: b.qtyA,
      qtyB: b.qtyB,
      delta: roundQty(b.qtyB - b.qtyA),
      groupKey,
      groupsA: b.groupsA,
      groupsB: b.groupsB,
      occurrencesA: b.occurrencesA,
      occurrencesB: b.occurrencesB,
      substituteApplied: b.substituteApplied,
    });
  }

  rows.sort((a, b) => {
    const sp = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (sp !== 0) return sp;
    const coreA = a.category === 'core' ? 0 : 1;
    const coreB = b.category === 'core' ? 0 : 1;
    if (coreA !== coreB) return coreA - coreB;
    const deltaDiff = Math.abs(b.delta) - Math.abs(a.delta);
    if (Math.abs(deltaDiff) > EPS) return deltaDiff;
    return a.component.localeCompare(b.component);
  });

  // Compute per-L2-group breakdown across all groups matching scope (ignoring selectedL2Groups so navigation stays complete)
  const groupScopeOptions: ComparisonOptions = {
    ...options,
    selectedL2Groups: [],
  };
  const allItemsA = extractItems(bomA.tree, groupScopeOptions, sharedKitSet, subMap);
  const allItemsB = extractItems(bomB.tree, groupScopeOptions, sharedKitSet, subMap);

  const l2MetaMap = new Map<string, { isElectrical: boolean; desc: string }>();
  for (const g of [...bomA.l2Groups, ...bomB.l2Groups]) {
    if (options.scope === 'electrical' && !g.isElectrical) continue;
    if (options.scope === 'mechanical' && g.isElectrical) continue;
    if (!l2MetaMap.has(g.code)) {
      l2MetaMap.set(g.code, { isElectrical: g.isElectrical, desc: g.description });
    }
  }

  const grpSummaryA = new Map(bomA.l2Groups.map((g) => [g.code, g]));
  const grpSummaryB = new Map(bomB.l2Groups.map((g) => [g.code, g]));

  const groupSummaries: GroupComparisonSummary[] = Array.from(l2MetaMap.entries())
    .sort(([codeA, metaA], [codeB, metaB]) =>
      compareL2Codes(
        { code: codeA, isElectrical: metaA.isElectrical },
        { code: codeB, isElectrical: metaB.isElectrical }
      )
    )
    .map(([code, meta]) => {
      const info = getL2GroupInfo(code, meta.desc);
      const mapA = new Map<string, number>();
      const mapB = new Map<string, number>();
      let leafRowsA = 0;
      let leafRowsB = 0;

      for (const it of allItemsA) {
        if (it.occurrence.l2Group === code) {
          leafRowsA += 1;
          mapA.set(it.component, roundQty((mapA.get(it.component) ?? 0) + it.qty));
        }
      }
      for (const it of allItemsB) {
        if (it.occurrence.l2Group === code) {
          leafRowsB += 1;
          mapB.set(it.component, roundQty((mapB.get(it.component) ?? 0) + it.qty));
        }
      }

      const allCodes = new Set([...mapA.keys(), ...mapB.keys()]);
      let exactMatchCount = 0;
      let diffCount = 0;
      let onlyACount = 0;
      let onlyBCount = 0;

      for (const c of allCodes) {
        const qa = mapA.get(c);
        const qb = mapB.get(c);
        if (qa !== undefined && qb === undefined) onlyACount += 1;
        else if (qa === undefined && qb !== undefined) onlyBCount += 1;
        else if (qa !== undefined && qb !== undefined) {
          if (Math.abs(qa - qb) <= EPS) exactMatchCount += 1;
          else diffCount += 1;
        }
      }

      return {
        code,
        location: info.location,
        labelZh: info.labelZh,
        leafRowsA,
        leafRowsB,
        uniqueA: mapA.size,
        uniqueB: mapB.size,
        sNumbersA: grpSummaryA.get(code)?.sNumberCount ?? 0,
        sNumbersB: grpSummaryB.get(code)?.sNumberCount ?? 0,
        exactMatchCount,
        diffCount,
        onlyACount,
        onlyBCount,
      };
    });

  let matchCount = 0;
  let movedCount = 0;
  let qtyDiffCount = 0;
  let onlyACount = 0;
  let onlyBCount = 0;
  let coreDiffCount = 0;

  for (const r of rows) {
    if (r.status === 'match') matchCount += 1;
    else if (r.status === 'moved') movedCount += 1;
    else if (r.status === 'qty_diff') qtyDiffCount += 1;
    else if (r.status === 'only_a') onlyACount += 1;
    else if (r.status === 'only_b') onlyBCount += 1;

    if (
      r.category === 'core' &&
      (r.status === 'qty_diff' || r.status === 'only_a' || r.status === 'only_b')
    ) {
      coreDiffCount += 1;
    }
  }

  const totalUnique = rows.length;
  const matchRate =
    totalUnique > 0
      ? Math.round(((matchCount + movedCount) / totalUnique) * 1000) / 10
      : 100;

  return {
    options,
    metaA: bomA.meta,
    metaB: bomB.meta,
    sourceStyleA: bomA.sourceStyle,
    sourceStyleB: bomB.sourceStyle,
    summary: {
      totalUnique,
      matchCount,
      movedCount,
      qtyDiffCount,
      onlyACount,
      onlyBCount,
      coreDiffCount,
      matchRate,
      leafRowsA: itemsA.length,
      leafRowsB: itemsB.length,
    },
    groupSummaries,
    rows,
    sharedKitSNumbers,
  };
}

export function crossCheckVcList(
  vc: VcChecklistData,
  bomA: ParsedBom,
  bomB: ParsedBom
): VcCrossCheckSummary {
  const collectL3Qty = (bom: ParsedBom): Map<string, number> => {
    const map = new Map<string, number>();
    const walk = (node: BomTreeNode) => {
      if (node.level === 3 && node.isElectrical) {
        map.set(node.component, roundQty((map.get(node.component) ?? 0) + node.qty));
      }
      for (const ch of node.children) walk(ch);
    };
    for (const r of bom.tree) walk(r);
    return map;
  };

  const mapA = collectL3Qty(bomA);
  const mapB = collectL3Qty(bomB);

  let selectedCount = 0;
  let matchedInBomA = 0;
  let missingInBomA = 0;
  let extraUnselectedInBomA = 0;

  const rows: VcCrossCheckRow[] = vc.items.map((vcItem) => {
    const qtyA = mapA.get(vcItem.sNumber) ?? 0;
    const qtyB = mapB.get(vcItem.sNumber) ?? 0;
    const inBomA = mapA.has(vcItem.sNumber);
    const inBomB = mapB.has(vcItem.sNumber);

    let status: VcCrossCheckRow['status'];
    if (vcItem.selected) {
      selectedCount += 1;
      if (inBomA) {
        matchedInBomA += 1;
        status = 'ok';
      } else {
        missingInBomA += 1;
        status = 'missing_in_a';
      }
    } else if (inBomA) {
      extraUnselectedInBomA += 1;
      status = 'extra_unselected_in_a';
    } else {
      status = 'unselected';
    }

    return {
      vcItem,
      inBomA,
      inBomB,
      qtyA,
      qtyB,
      status,
    };
  });

  return {
    totalVcItems: vc.items.length,
    selectedCount,
    matchedInBomA,
    missingInBomA,
    extraUnselectedInBomA,
    rows,
  };
}

export function buildAlignedHierarchyDiff(
  bomA: ParsedBom,
  bomB: ParsedBom,
  options: ComparisonOptions
): AlignedHierarchyDiffResult {
  const comparison = compareBoms(bomA, bomB, options);
  const diffByKey = new Map<string, DiffRow>();
  for (const r of comparison.rows) {
    diffByKey.set(r.key, r);
  }
  const sharedKitSet = new Set(comparison.sharedKitSNumbers);
  const subMap = buildSubstituteMap(options.substitutes, options.applySubstitutes);

  let maxLevel = 2;

  const annotateTree = (
    node: BomTreeNode,
    side: 'A' | 'B',
    insideEvaluatedKit = false
  ): AnnotatedBomNode => {
    if (node.level > maxLevel) maxLevel = node.level;

    const sub = subMap.get(node.component);
    const canonical = sub ? sub.target : node.component;
    const isEvaluatedKit =
      !insideEvaluatedKit &&
      options.mode === 'kit-aware' &&
      node.level >= 3 &&
      node.children.length > 0 &&
      sharedKitSet.has(node.component);

    const children = node.children.map((ch) =>
      annotateTree(ch, side, insideEvaluatedKit || isEvaluatedKit)
    );

    const isLeaf = node.level >= 3 && node.children.length === 0;
    const shouldLookupDiff = isEvaluatedKit || (isLeaf && !insideEvaluatedKit);

    let conflictState: NodeConflictState = 'group_parent';
    let selfTotalQty = node.qty;
    let counterpartQty = 0;
    let qtyDelta = 0;
    let counterpartGroups: Record<string, number> = {};
    let substituteApplied = sub?.note;

    if (shouldLookupDiff) {
      const lookupKey =
        options.mode === 'group-leaf'
          ? `${node.l2Group}::${canonical}`
          : canonical;
      const diffRow = diffByKey.get(lookupKey);
      if (diffRow) {
        selfTotalQty = side === 'A' ? diffRow.qtyA : diffRow.qtyB;
        counterpartQty = side === 'A' ? diffRow.qtyB : diffRow.qtyA;
        qtyDelta = roundQty(counterpartQty - selfTotalQty);
        counterpartGroups = side === 'A' ? diffRow.groupsB : diffRow.groupsA;
        if (diffRow.substituteApplied) {
          substituteApplied = diffRow.substituteApplied;
        }

        if (
          (side === 'A' && diffRow.status === 'only_a') ||
          (side === 'B' && diffRow.status === 'only_b')
        ) {
          conflictState = 'only_self';
        } else if (diffRow.status === 'qty_diff') {
          conflictState = 'qty_diff';
        } else if (diffRow.status === 'moved') {
          conflictState = 'moved';
        } else {
          conflictState = 'match';
        }
      } else {
        conflictState = 'match';
      }
    } else if (insideEvaluatedKit) {
      // Children under a shared kit inherit neutral display so they stay visible without double-counting
      conflictState = 'match';
      selfTotalQty = node.qty;
      counterpartQty = node.qty;
    }

    let subtreeConflictCount = 0;
    let subtreeMovedCount = 0;
    let subtreeLeafCount = 0;

    if (isEvaluatedKit) {
      subtreeLeafCount = 1;
      if (conflictState === 'only_self' || conflictState === 'qty_diff') {
        subtreeConflictCount = 1;
      } else if (conflictState === 'moved') {
        subtreeMovedCount = 1;
      }
    } else if (isLeaf) {
      if (!insideEvaluatedKit) {
        subtreeLeafCount = 1;
        if (conflictState === 'only_self' || conflictState === 'qty_diff') {
          subtreeConflictCount = 1;
        } else if (conflictState === 'moved') {
          subtreeMovedCount = 1;
        }
      }
    } else {
      for (const ch of children) {
        subtreeConflictCount += ch.subtreeConflictCount;
        subtreeMovedCount += ch.subtreeMovedCount;
        subtreeLeafCount += ch.subtreeLeafCount;
      }
    }

    return {
      ...node,
      canonicalComponent: canonical,
      conflictState,
      counterpartQty,
      selfTotalQty,
      qtyDelta,
      counterpartGroups,
      subtreeConflictCount,
      subtreeMovedCount,
      subtreeLeafCount,
      substituteApplied,
      children,
    };
  };

  const countTreeRows = (node: AnnotatedBomNode | null): number => {
    if (!node) return 0;
    let count = 1;
    for (const ch of node.children) count += countTreeRows(ch);
    return count;
  };

  const collectL2Nodes = (bom: ParsedBom): Map<string, BomTreeNode> => {
    const map = new Map<string, BomTreeNode>();
    const walk = (n: BomTreeNode) => {
      if (n.level === 2) {
        const scopeOk =
          options.scope === 'all' ||
          (options.scope === 'electrical' && n.isElectrical) ||
          (options.scope === 'mechanical' && !n.isElectrical);
        const groupOk =
          options.selectedL2Groups.length === 0 ||
          options.selectedL2Groups.includes(n.component);
        if (scopeOk && groupOk) {
          // Handle rare duplicate L2 code by disambiguating key with index
          const key = map.has(n.component) ? `${n.component}#${n.rowIndex}` : n.component;
          map.set(key, n);
        }
        return;
      }
      for (const ch of n.children) walk(ch);
    };
    for (const r of bom.tree) walk(r);
    return map;
  };

  const l2MapA = collectL2Nodes(bomA);
  const l2MapB = collectL2Nodes(bomB);

  // Preserve original Excel order while prioritizing RS_GROUP_ORDER for electrical groups
  const allKeys = Array.from(new Set([...l2MapA.keys(), ...l2MapB.keys()]));
  allKeys.sort((ka, kb) => {
    const na = l2MapA.get(ka) ?? l2MapB.get(ka)!;
    const nb = l2MapA.get(kb) ?? l2MapB.get(kb)!;
    const wa = l2SortWeight(na.component, na.isElectrical);
    const wb = l2SortWeight(nb.component, nb.isElectrical);
    if (wa[0] !== wb[0]) return wa[0] - wb[0];
    if (wa[1] !== wb[1]) return wa[1] - wb[1];
    return na.rowIndex - nb.rowIndex;
  });

  let totalConflictsA = 0;
  let totalConflictsB = 0;
  let totalMovedA = 0;
  let totalMovedB = 0;

  const sections: AlignedL2Section[] = allKeys.map((key) => {
    const rawA = l2MapA.get(key) ?? null;
    const rawB = l2MapB.get(key) ?? null;
    const nodeA = rawA ? annotateTree(rawA, 'A') : null;
    const nodeB = rawB ? annotateTree(rawB, 'B') : null;
    const refNode = (rawA ?? rawB)!;
    const info = getL2GroupInfo(refNode.component, refNode.description);

    const conflictCountA = nodeA?.subtreeConflictCount ?? 0;
    const conflictCountB = nodeB?.subtreeConflictCount ?? 0;
    const movedCountA = nodeA?.subtreeMovedCount ?? 0;
    const movedCountB = nodeB?.subtreeMovedCount ?? 0;

    totalConflictsA += conflictCountA;
    totalConflictsB += conflictCountB;
    totalMovedA += movedCountA;
    totalMovedB += movedCountB;

    return {
      key,
      l1Group: refNode.l1Group,
      l2Code: refNode.component,
      labelZh: info.labelZh,
      location: info.location,
      isElectrical: refNode.isElectrical,
      nodeA,
      nodeB,
      conflictCountA,
      conflictCountB,
      movedCountA,
      movedCountB,
      totalRowsA: countTreeRows(nodeA),
      totalRowsB: countTreeRows(nodeB),
    };
  });

  return {
    sections,
    totalConflictsA,
    totalConflictsB,
    totalMovedA,
    totalMovedB,
    maxLevel,
  };
}

export function reallocateBomToTemplate(
  templateBom: ParsedBom,
  sourceBom: ParsedBom,
  templateSide: 'A' | 'B',
  options: ReallocationOptions
): ReallocationResult {
  const subMap = buildSubstituteMap(options.substitutes, options.applySubstitutes);

  const scopeMatches = (isElectrical: boolean): boolean => {
    if (options.scope === 'electrical') return isElectrical;
    if (options.scope === 'mechanical') return !isElectrical;
    return true;
  };

  interface PoolEntry {
    id: string;
    l2Group: string;
    l1Group: string;
    isElectrical: boolean;
    rowIndex: number;
    level: number;
    component: string;
    canonicalComponent: string;
    description: string;
    size: string;
    uom: string;
    originalQty: number;
    remainingQty: number;
    usedQty: number;
  }

  const poolByCanonical = new Map<string, PoolEntry[]>();
  const sourceL2Meta = new Map<string, { l1Group: string; desc: string; isElectrical: boolean; rowIndex: number }>();

  const collectSourcePool = (node: BomTreeNode) => {
    if (node.level === 2 && scopeMatches(node.isElectrical)) {
      if (!sourceL2Meta.has(node.component)) {
        sourceL2Meta.set(node.component, {
          l1Group: node.l1Group,
          desc: node.description,
          isElectrical: node.isElectrical,
          rowIndex: node.rowIndex,
        });
      }
    }
    if (
      node.level >= 3 &&
      node.children.length === 0 &&
      node.l2Group &&
      scopeMatches(node.isElectrical)
    ) {
      const sub = subMap.get(node.component);
      const canonical = sub ? sub.target : node.component;
      const entry: PoolEntry = {
        id: `src-${node.rowIndex}`,
        l2Group: node.l2Group,
        l1Group: node.l1Group,
        isElectrical: node.isElectrical,
        rowIndex: node.rowIndex,
        level: node.level,
        component: node.component,
        canonicalComponent: canonical,
        description: node.description,
        size: node.size,
        uom: node.uom,
        originalQty: node.qty,
        remainingQty: node.qty,
        usedQty: 0,
      };
      const list = poolByCanonical.get(canonical);
      if (list) list.push(entry);
      else poolByCanonical.set(canonical, [entry]);
    }
    for (const ch of node.children) collectSourcePool(ch);
  };
  for (const r of sourceBom.tree) collectSourcePool(r);

  // Clone template L2 nodes into ReallocatedBomNode trees and collect leaf refs in exact Excel order
  const templateL2Map = new Map<string, ReallocatedBomNode>();
  const templateLeaves: ReallocatedBomNode[] = [];

  const cloneNode = (node: BomTreeNode): ReallocatedBomNode => {
    const sub = subMap.get(node.component);
    const canonical = sub ? sub.target : node.component;
    const children = node.children.map(cloneNode);
    const isLeaf = node.level >= 3 && children.length === 0;
    const cloned: ReallocatedBomNode = {
      ...node,
      canonicalComponent: canonical,
      reallocStatus: isLeaf ? 'missing' : 'group_parent',
      needQty: isLeaf ? node.qty : 0,
      allocatedQty: 0,
      shortageQty: isLeaf ? node.qty : 0,
      sources: [],
      substituteApplied: sub?.note,
      subtreeLeafCount: isLeaf ? 1 : 0,
      subtreeFullMatchCount: 0,
      subtreeCrossGroupCount: 0,
      subtreeShortageCount: 0,
      children,
    };
    if (isLeaf) {
      templateLeaves.push(cloned);
    }
    return cloned;
  };

  const collectTemplateL2 = (node: BomTreeNode) => {
    if (node.level === 2 && scopeMatches(node.isElectrical)) {
      const key = templateL2Map.has(node.component)
        ? `${node.component}#${node.rowIndex}`
        : node.component;
      templateL2Map.set(key, cloneNode(node));
      return;
    }
    for (const ch of node.children) collectTemplateL2(ch);
  };
  for (const r of templateBom.tree) collectTemplateL2(r);

  const allocateFromPool = (leaf: ReallocatedBomNode, sameGroupOnly: boolean) => {
    let remNeed = roundQty(leaf.needQty - leaf.allocatedQty);
    if (remNeed <= EPS) return;
    const candidates = poolByCanonical.get(leaf.canonicalComponent);
    if (!candidates) return;

    for (const entry of candidates) {
      if (entry.remainingQty <= EPS) continue;
      if (sameGroupOnly && entry.l2Group !== leaf.l2Group) continue;

      const take = roundQty(Math.min(remNeed, entry.remainingQty));
      if (take <= EPS) continue;

      entry.remainingQty = roundQty(entry.remainingQty - take);
      entry.usedQty = roundQty(entry.usedQty + take);
      leaf.allocatedQty = roundQty(leaf.allocatedQty + take);
      remNeed = roundQty(remNeed - take);

      const ref: ReallocSourceRef = {
        sourceL2: entry.l2Group,
        sourceRowIndex: entry.rowIndex,
        allocatedQty: take,
        isCrossGroup: entry.l2Group !== leaf.l2Group,
        originalComponent: entry.component,
      };
      leaf.sources.push(ref);

      if (remNeed <= EPS) break;
    }
  };

  // Pass 1: Strict same L2 group allocation first
  for (const leaf of templateLeaves) {
    allocateFromPool(leaf, true);
  }

  // Pass 2: Cross-L2 group reallocation (if enabled)
  if (options.allowCrossGroup) {
    for (const leaf of templateLeaves) {
      allocateFromPool(leaf, false);
    }
  }

  // Finalize leaf statuses
  let sameGroupFullCount = 0;
  let crossGroupFullCount = 0;
  let shortageRowCount = 0;
  let missingRowCount = 0;

  for (const leaf of templateLeaves) {
    leaf.shortageQty = roundQty(Math.max(0, leaf.needQty - leaf.allocatedQty));
    if (leaf.shortageQty <= EPS) {
      const usedCross = leaf.sources.some((s) => s.isCrossGroup);
      if (usedCross) {
        leaf.reallocStatus = 'exact_cross_group';
        crossGroupFullCount += 1;
      } else {
        leaf.reallocStatus = 'exact_same_group';
        sameGroupFullCount += 1;
      }
    } else if (leaf.allocatedQty > EPS) {
      leaf.reallocStatus = 'partial_shortage';
      shortageRowCount += 1;
    } else {
      leaf.reallocStatus = 'missing';
      shortageRowCount += 1;
      missingRowCount += 1;
    }
  }

  // Roll up parent S-number & L2 stats bottom-up
  const rollupNode = (node: ReallocatedBomNode) => {
    if (node.level >= 3 && node.children.length === 0) {
      node.subtreeLeafCount = 1;
      node.subtreeFullMatchCount =
        node.reallocStatus === 'exact_same_group' ||
        node.reallocStatus === 'exact_cross_group'
          ? 1
          : 0;
      node.subtreeCrossGroupCount =
        node.reallocStatus === 'exact_cross_group' ? 1 : 0;
      node.subtreeShortageCount =
        node.reallocStatus === 'partial_shortage' ||
        node.reallocStatus === 'missing'
          ? 1
          : 0;
      return;
    }

    let leaves = 0;
    let full = 0;
    let cross = 0;
    let short = 0;
    for (const ch of node.children) {
      rollupNode(ch);
      leaves += ch.subtreeLeafCount;
      full += ch.subtreeFullMatchCount;
      cross += ch.subtreeCrossGroupCount;
      short += ch.subtreeShortageCount;
    }
    node.subtreeLeafCount = leaves;
    node.subtreeFullMatchCount = full;
    node.subtreeCrossGroupCount = cross;
    node.subtreeShortageCount = short;
  };

  for (const l2Node of templateL2Map.values()) {
    rollupNode(l2Node);
  }

  // Group leftover surplus pool items by their original Source L2 group
  const surplusByL2 = new Map<string, SurplusPoolItem[]>();
  let surplusItemCount = 0;

  for (const entries of poolByCanonical.values()) {
    for (const entry of entries) {
      if (entry.remainingQty <= EPS) continue;
      surplusItemCount += 1;
      const item: SurplusPoolItem = {
        id: entry.id,
        l2Group: entry.l2Group,
        rowIndex: entry.rowIndex,
        level: entry.level,
        component: entry.component,
        canonicalComponent: entry.canonicalComponent,
        description: entry.description,
        size: entry.size,
        uom: entry.uom,
        originalQty: entry.originalQty,
        surplusQty: entry.remainingQty,
        isCompletelyExtra: entry.usedQty <= EPS,
        category: classifyMaterialCategory(entry.description, entry.uom),
      };
      const list = surplusByL2.get(entry.l2Group);
      if (list) list.push(item);
      else surplusByL2.set(entry.l2Group, [item]);
    }
  }

  for (const list of surplusByL2.values()) {
    list.sort((a, b) => {
      if (a.isCompletelyExtra !== b.isCompletelyExtra) {
        return a.isCompletelyExtra ? -1 : 1;
      }
      const coreA = a.category === 'core' ? 0 : 1;
      const coreB = b.category === 'core' ? 0 : 1;
      if (coreA !== coreB) return coreA - coreB;
      return a.rowIndex - b.rowIndex;
    });
  }

  // Combine template L2 sections + any L2 sections that exist only in Source BOM
  const allKeys = Array.from(
    new Set([...templateL2Map.keys(), ...sourceL2Meta.keys()])
  );

  allKeys.sort((ka, kb) => {
    const ta = templateL2Map.get(ka);
    const tb = templateL2Map.get(kb);
    const sa = sourceL2Meta.get(ka);
    const sb = sourceL2Meta.get(kb);
    const codeA = ta?.component ?? ka;
    const codeB = tb?.component ?? kb;
    const elecA = ta?.isElectrical ?? sa?.isElectrical ?? isElectricalL2Code(codeA);
    const elecB = tb?.isElectrical ?? sb?.isElectrical ?? isElectricalL2Code(codeB);
    const wa = l2SortWeight(codeA, elecA);
    const wb = l2SortWeight(codeB, elecB);
    if (wa[0] !== wb[0]) return wa[0] - wb[0];
    if (wa[1] !== wb[1]) return wa[1] - wb[1];
    return (ta?.rowIndex ?? sa?.rowIndex ?? 0) - (tb?.rowIndex ?? sb?.rowIndex ?? 0);
  });

  const sections: ReallocatedL2Section[] = allKeys.map((key) => {
    const tNode = templateL2Map.get(key) ?? null;
    const sMeta = sourceL2Meta.get(key);
    const l2Code = tNode?.component ?? key;
    const l1Group = tNode?.l1Group ?? sMeta?.l1Group ?? '';
    const isElectrical = tNode?.isElectrical ?? sMeta?.isElectrical ?? isElectricalL2Code(l2Code);
    const info = getL2GroupInfo(l2Code, tNode?.description ?? sMeta?.desc ?? '');
    const surplusItems = surplusByL2.get(l2Code) ?? [];

    const leafCount = tNode?.subtreeLeafCount ?? 0;
    const crossCount = tNode?.subtreeCrossGroupCount ?? 0;
    const fullCount = tNode?.subtreeFullMatchCount ?? 0;
    const sameCount = Math.max(0, fullCount - crossCount);
    const shortCount = tNode?.subtreeShortageCount ?? 0;

    return {
      key,
      l1Group,
      l2Code,
      labelZh: info.labelZh,
      location: info.location,
      isElectrical,
      templateNode: tNode,
      surplusItems,
      leafCount,
      sameGroupFullCount: sameCount,
      crossGroupFullCount: crossCount,
      shortageCount: shortCount,
      surplusCount: surplusItems.length,
    };
  });

  const totalTemplateLeaves = templateLeaves.length;
  const fulfillmentRate =
    totalTemplateLeaves > 0
      ? Math.round(
          ((sameGroupFullCount + crossGroupFullCount) / totalTemplateLeaves) *
            1000
        ) / 10
      : 100;

  return {
    templateSide,
    templateMeta: templateBom.meta,
    sourceMeta: sourceBom.meta,
    sections,
    summary: {
      totalTemplateLeaves,
      sameGroupFullCount,
      crossGroupFullCount,
      shortageRowCount,
      missingRowCount,
      surplusItemCount,
      fulfillmentRate,
    },
  };
}
