import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Crosshair,
  Search,
  SearchCheck,
  X,
} from 'lucide-react';
import type {
  AlignedHierarchyDiffResult,
  AlignedL2Section,
  AnnotatedBomNode,
  ComparisonMode,
  ComparisonScope,
  DiffRow,
} from '../../shared/types';

interface HierarchyDiffViewProps {
  hierarchy: AlignedHierarchyDiffResult;
  diffRows: DiffRow[];
  orderLabelA: string;
  orderLabelB: string;
  mode: ComparisonMode;
  scope: ComparisonScope;
  applySubstitutes: boolean;
  sharedKitCount: number;
  onChangeMode: (mode: ComparisonMode) => void;
  onChangeScope: (scope: ComparisonScope) => void;
  onToggleSubstitutes: (enabled: boolean) => void;
  onInspectDiffRow: (row: DiffRow) => void;
}

function formatQty(val: number): string {
  if (Math.abs(val) < 1e-9) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, '');
}

function formatExcelLevel(level: number): string {
  return `${'.'.repeat(Math.min(level, 7))}${level}`;
}

function collectIdsUpToLevel(
  sections: AlignedL2Section[],
  maxExpandLevel: number
): { sectionsOpen: Set<string>; nodesOpen: Set<string> } {
  const sectionsOpen = new Set<string>();
  const nodesOpen = new Set<string>();

  const walk = (node: AnnotatedBomNode | null, side: 'A' | 'B') => {
    if (!node) return;
    if (node.children.length > 0 && node.level < maxExpandLevel) {
      nodesOpen.add(`${side}:${node.id}`);
    }
    for (const ch of node.children) walk(ch, side);
  };

  for (const sec of sections) {
    if (maxExpandLevel >= 3) {
      sectionsOpen.add(sec.key);
    }
    walk(sec.nodeA, 'A');
    walk(sec.nodeB, 'B');
  }
  return { sectionsOpen, nodesOpen };
}

function collectConflictBranchIds(sections: AlignedL2Section[]): {
  sectionsOpen: Set<string>;
  nodesOpen: Set<string>;
} {
  const sectionsOpen = new Set<string>();
  const nodesOpen = new Set<string>();

  const walk = (node: AnnotatedBomNode | null, side: 'A' | 'B') => {
    if (!node) return;
    if (node.children.length > 0 && node.subtreeConflictCount > 0) {
      nodesOpen.add(`${side}:${node.id}`);
      for (const ch of node.children) walk(ch, side);
    }
  };

  for (const sec of sections) {
    if (sec.conflictCountA > 0 || sec.conflictCountB > 0) {
      sectionsOpen.add(sec.key);
      walk(sec.nodeA, 'A');
      walk(sec.nodeB, 'B');
    }
  }
  return { sectionsOpen, nodesOpen };
}

function collectMatchingPathIds(
  sections: AlignedL2Section[],
  targetCanonical: string
): { sectionsOpen: Set<string>; nodesOpen: Set<string> } {
  const sectionsOpen = new Set<string>();
  const nodesOpen = new Set<string>();

  const walk = (node: AnnotatedBomNode | null, side: 'A' | 'B'): boolean => {
    if (!node) return false;
    let found = node.canonicalComponent === targetCanonical;
    for (const ch of node.children) {
      if (walk(ch, side)) found = true;
    }
    if (found && node.children.length > 0) {
      nodesOpen.add(`${side}:${node.id}`);
    }
    return found;
  };

  for (const sec of sections) {
    const inA = walk(sec.nodeA, 'A');
    const inB = walk(sec.nodeB, 'B');
    if (inA || inB) {
      sectionsOpen.add(sec.key);
    }
  }
  return { sectionsOpen, nodesOpen };
}

function nodeMatchesQuery(node: AnnotatedBomNode, q: string): boolean {
  if (!q) return true;
  if (
    node.component.toLowerCase().includes(q) ||
    node.canonicalComponent.toLowerCase().includes(q) ||
    node.description.toLowerCase().includes(q) ||
    node.l2Group.toLowerCase().includes(q) ||
    `r${node.rowIndex}`.includes(q)
  ) {
    return true;
  }
  return node.children.some((ch) => nodeMatchesQuery(ch, q));
}

function hasAnyConflict(node: AnnotatedBomNode): boolean {
  return (
    node.conflictState === 'only_self' ||
    node.conflictState === 'qty_diff' ||
    node.subtreeConflictCount > 0
  );
}

export function HierarchyDiffView({
  hierarchy,
  diffRows,
  orderLabelA,
  orderLabelB,
  mode,
  scope,
  applySubstitutes,
  sharedKitCount,
  onChangeMode,
  onChangeScope,
  onToggleSubstitutes,
  onInspectDiffRow,
}: HierarchyDiffViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyConflictBranches, setOnlyConflictBranches] = useState(false);
  const [focusedCanonical, setFocusedCanonical] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<string>('L3');

  // Default: open L2 sections so L3 S-numbers / EPLAN items are immediately visible
  const [openSections, setOpenSections] = useState<Set<string>>(
    () => collectIdsUpToLevel(hierarchy.sections, 3).sectionsOpen
  );
  const [openNodes, setOpenNodes] = useState<Set<string>>(
    () => collectIdsUpToLevel(hierarchy.sections, 3).nodesOpen
  );

  // Keep sections synced when files or scope change
  useEffect(() => {
    const init = collectIdsUpToLevel(hierarchy.sections, 3);
    setOpenSections(init.sectionsOpen);
    setOpenNodes(init.nodesOpen);
    setActivePreset('L3');
    setFocusedCanonical(null);
  }, [hierarchy.sections]);

  const diffByCanonical = useMemo(() => {
    const map = new Map<string, DiffRow>();
    for (const r of diffRows) {
      if (!map.has(r.component)) {
        map.set(r.component, r);
      }
    }
    return map;
  }, [diffRows]);

  const applyLevelPreset = (preset: 'L2' | 'L3' | 'L4' | 'ALL' | 'CONFLICT') => {
    setActivePreset(preset);
    if (preset === 'CONFLICT') {
      const next = collectConflictBranchIds(hierarchy.sections);
      setOpenSections(next.sectionsOpen);
      setOpenNodes(next.nodesOpen);
      return;
    }
    const lvl =
      preset === 'L2' ? 2 : preset === 'L3' ? 3 : preset === 'L4' ? 4 : 99;
    const next = collectIdsUpToLevel(hierarchy.sections, lvl);
    setOpenSections(next.sectionsOpen);
    setOpenNodes(next.nodesOpen);
  };

  const toggleSection = (key: string) => {
    setActivePreset('');
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleNode = (nodeKey: string) => {
    setActivePreset('');
    setOpenNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodeKey)) next.delete(nodeKey);
      else next.add(nodeKey);
      return next;
    });
  };

  const handleFocusMaterial = (node: AnnotatedBomNode) => {
    const target = node.canonicalComponent;
    setFocusedCanonical(target);
    const expanded = collectMatchingPathIds(hierarchy.sections, target);
    setOpenSections((prev) => new Set([...prev, ...expanded.sectionsOpen]));
    setOpenNodes((prev) => new Set([...prev, ...expanded.nodesOpen]));
  };

  const q = searchQuery.trim().toLowerCase();

  const visibleSections = useMemo(() => {
    return hierarchy.sections.filter((sec) => {
      if (
        onlyConflictBranches &&
        sec.conflictCountA === 0 &&
        sec.conflictCountB === 0
      ) {
        return false;
      }
      if (!q) return true;
      const headerHit =
        sec.l2Code.toLowerCase().includes(q) ||
        sec.labelZh.toLowerCase().includes(q) ||
        sec.location.toLowerCase().includes(q);
      if (headerHit) return true;
      return (
        (sec.nodeA !== null && nodeMatchesQuery(sec.nodeA, q)) ||
        (sec.nodeB !== null && nodeMatchesQuery(sec.nodeB, q))
      );
    });
  }, [hierarchy.sections, onlyConflictBranches, q]);

  const focusedDiffRow = focusedCanonical
    ? diffByCanonical.get(focusedCanonical) ?? null
    : null;

  const renderBadge = (node: AnnotatedBomNode, side: 'A' | 'B') => {
    // Leaf or kit-evaluated conflict status
    if (node.conflictState === 'only_self') {
      return (
        <span
          className={`status-cell ${
            side === 'A' ? 'status-only_a' : 'status-only_b'
          }`}
        >
          {side === 'A' ? '仅左表' : '仅右表'}
        </span>
      );
    }
    if (node.conflictState === 'qty_diff') {
      const leftQty = side === 'A' ? node.selfTotalQty : node.counterpartQty;
      const rightQty = side === 'A' ? node.counterpartQty : node.selfTotalQty;
      return (
        <span
          className="status-cell status-qty_diff"
          title={`全机/组汇总对比：左表合计 ${formatQty(leftQty)} ${node.uom}，右表合计 ${formatQty(rightQty)} ${node.uom}`}
        >
          冲突 (左{formatQty(leftQty)}/右{formatQty(rightQty)})
        </span>
      );
    }
    if (node.conflictState === 'moved') {
      const targetGroups = Object.keys(node.counterpartGroups);
      const otherGroup = targetGroups.find((g) => g !== node.l2Group);
      const hint = otherGroup
        ? `跨组→${otherGroup}`
        : targetGroups.length > 0
          ? `合并→${targetGroups[0]}`
          : '跨组一致';
      return (
        <span
          className="status-cell status-moved"
          title={`总量一致 (${formatQty(node.selfTotalQty)} ${node.uom})，对侧分布: ${targetGroups.join(', ')}`}
        >
          {hint}
        </span>
      );
    }
    if (node.conflictState === 'group_parent') {
      if (node.subtreeConflictCount > 0) {
        return (
          <span className="status-cell status-qty_diff">
            含 {node.subtreeConflictCount} 冲突
          </span>
        );
      }
      if (node.subtreeMovedCount > 0) {
        return (
          <span className="status-cell status-moved">
            含 {node.subtreeMovedCount} 跨组
          </span>
        );
      }
      if (node.children.length > 0) {
        return <span className="text-[13px] text-[var(--text-muted)]">全一致</span>;
      }
    }
    return <span className="text-[13px] text-[var(--text-muted)]">一致</span>;
  };

  const renderTreeRows = (
    nodes: AnnotatedBomNode[],
    side: 'A' | 'B',
    depth: number
  ): React.ReactNode => {
    return nodes.map((node) => {
      if (onlyConflictBranches && !hasAnyConflict(node)) {
        return null;
      }
      if (q && !nodeMatchesQuery(node, q)) {
        return null;
      }

      const nodeKey = `${side}:${node.id}`;
      const hasChildren = node.children.length > 0;
      const isExpanded = q.length > 0 || openNodes.has(nodeKey);
      const isFocused =
        focusedCanonical !== null &&
        node.canonicalComponent === focusedCanonical;
      const isDirectQueryHit =
        q.length > 0 &&
        (node.component.toLowerCase().includes(q) ||
          node.description.toLowerCase().includes(q));

      let rowBg = 'bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]';
      let leftStripe = 'border-l-[3px] border-l-transparent';

      if (isFocused) {
        rowBg = 'bg-[#dbeafe]';
        leftStripe = 'border-l-[3px] border-l-[var(--accent)]';
      } else if (isDirectQueryHit) {
        rowBg = 'bg-[#fef9c3]';
      } else if (node.conflictState === 'only_self') {
        rowBg = side === 'A' ? 'bg-[#fff5f5] hover:bg-[#fee2e2]' : 'bg-[#f0fdfa] hover:bg-[#ccfbf1]';
        leftStripe =
          side === 'A'
            ? 'border-l-[3px] border-l-[var(--status-only-a)]'
            : 'border-l-[3px] border-l-[var(--status-only-b)]';
      } else if (node.conflictState === 'qty_diff') {
        rowBg = 'bg-[#fffbeb] hover:bg-[#fef3c7]';
        leftStripe = 'border-l-[3px] border-l-[var(--status-qty)]';
      } else if (node.conflictState === 'group_parent' && node.subtreeConflictCount > 0) {
        rowBg = 'bg-[#fafcff] hover:bg-[var(--bg-hover)]';
        leftStripe = 'border-l-[3px] border-l-[#d97706]';
      } else if (node.conflictState === 'moved') {
        rowBg = 'bg-[#f8fbff] hover:bg-[#eff6ff]';
        leftStripe = 'border-l-[3px] border-l-[var(--status-moved)]';
      }

      return (
        <div key={nodeKey}>
          <div
            onClick={() => handleFocusMaterial(node)}
            className={`grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-2 py-1.5 pr-2.5 border-b border-[var(--border-subtle)] cursor-pointer transition-colors duration-150 ${rowBg} ${leftStripe}`}
            style={{ paddingInlineStart: `${0.4 + depth * 1.1}rem` }}
          >
            {/* Hierarchy chevron + Excel level + Component + Description */}
            <div className="flex items-center gap-1.5 min-w-0">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleNode(nodeKey);
                  }}
                  aria-expanded={isExpanded}
                  aria-label={`${isExpanded ? '收起' : '展开'} ${node.component}`}
                  className="inline-flex items-center justify-center w-5 h-5 rounded text-[var(--text-secondary)] hover:bg-[var(--bg-recessed)] border-0 bg-transparent cursor-pointer shrink-0"
                >
                  {isExpanded ? (
                    <ChevronDown size={14} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={14} aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span
                  className="w-5 h-5 inline-flex items-center justify-center text-[var(--border-strong)] shrink-0 select-none"
                  aria-hidden="true"
                >
                  ·
                </span>
              )}

              <span
                className="font-code text-[13px] text-[var(--text-muted)] shrink-0"
                title={`Excel 原始层级: ${node.level}`}
              >
                {formatExcelLevel(node.level)}
              </span>

              <span
                className={`font-code text-[13px] shrink-0 ${
                  hasChildren
                    ? 'font-semibold text-[var(--accent)]'
                    : 'font-medium text-[var(--text-primary)]'
                }`}
              >
                {node.component}
              </span>

              <span
                className="text-[13px] text-[var(--text-secondary)] truncate min-w-0"
                title={node.description}
              >
                {node.description}
              </span>
            </div>

            {/* Original Excel Qty + UoM */}
            <div className="text-right tabular-nums text-[13px] whitespace-nowrap">
              <span className="font-semibold text-[var(--text-primary)]">
                {formatQty(node.qty)}
              </span>{' '}
              <span className="text-[var(--text-muted)]">{node.uom}</span>
            </div>

            {/* Conflict status marker */}
            <div className="shrink-0 text-right min-w-[78px]">
              {renderBadge(node, side)}
            </div>

            {/* Original Excel Row index */}
            <span
              className="font-code text-[13px] text-[var(--text-muted)] w-11 text-right shrink-0"
              title={`原 Excel 第 ${node.rowIndex} 行`}
            >
              R{node.rowIndex}
            </span>
          </div>

          {hasChildren && isExpanded && (
            <div className="tree-branch">
              {renderTreeRows(node.children, side, depth + 1)}
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <div className="space-y-4">
      {/* Level & comparison controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)] min-w-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            按层级展开:
          </span>
          <div
            className="segmented-group"
            role="group"
            aria-label="按 Excel 层级展开或收回"
          >
            {(
              [
                ['L2', '仅 2 层级'],
                ['L3', '展开到 3 层 (S号)'],
                ['L4', '展开到 4 层'],
                ['ALL', '全部展开'],
                ['CONFLICT', '仅展开冲突分支'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={activePreset === id}
                data-active={activePreset === id}
                onClick={() => applyLevelPreset(id)}
                className="segmented-option"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
          <div
            className="segmented-group"
            role="radiogroup"
            aria-label="冲突判定规则"
          >
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'global-leaf'}
              onClick={() => onChangeMode('global-leaf')}
              className="segmented-option"
            >
              全机汇总判冲突
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'group-leaf'}
              onClick={() => onChangeMode('group-leaf')}
              className="segmented-option"
            >
              同组内判冲突
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'kit-aware'}
              onClick={() => onChangeMode('kit-aware')}
              className="segmented-option"
            >
              共享套件合并 ({sharedKitCount})
            </button>
          </div>
        </div>
      </div>

      {/* Filter & search row */}
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative flex-1 min-w-[220px] max-w-[360px]">
          <Search
            size={15}
            aria-hidden="true"
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索物料号、S 号、描述或行号 (如 R1068)..."
            aria-label="在原表层级中搜索物料"
            className="w-full pl-9 pr-3 py-1.5 text-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[6px] text-[var(--text-primary)]"
          />
        </label>

        <select
          aria-label="BOM 电气与机械范围"
          value={scope}
          onChange={(e) => onChangeScope(e.target.value as ComparisonScope)}
          className="px-2.5 py-1.5 text-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[6px] text-[var(--text-primary)]"
        >
          <option value="electrical">仅电气 2 层级组 (E*/I*)</option>
          <option value="all">原表全部 (电气 + 机械)</option>
          <option value="mechanical">仅机械 2 层级组</option>
        </select>

        <label className="inline-flex items-center gap-2 px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[6px] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={onlyConflictBranches}
            onChange={(e) => {
              const checked = e.target.checked;
              setOnlyConflictBranches(checked);
              if (checked) {
                applyLevelPreset('CONFLICT');
              }
            }}
            className="w-4 h-4 accent-[var(--accent)]"
          />
          <span>仅看含冲突分支 (隐藏无冲突)</span>
        </label>

        <label className="inline-flex items-center gap-2 px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[6px] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={applySubstitutes}
            onChange={(e) => onToggleSubstitutes(e.target.checked)}
            className="w-4 h-4 accent-[var(--accent)]"
          />
          <span>1:1 替代归一化</span>
        </label>

        <span className="ml-auto text-[13px] text-[var(--text-muted)]">
          点击任意物料行可两侧联动高亮定位
        </span>
      </div>

      {/* Cross-side focus banner when a material row is clicked */}
      {focusedCanonical && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-[6px] bg-[var(--accent-tint)] border border-[#bfdbfe] text-[14px]"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <Crosshair size={16} aria-hidden="true" className="text-[var(--accent)] shrink-0" />
            <span>
              已联动定位物料{' '}
              <strong className="font-code text-[var(--accent)]">
                {focusedCanonical}
              </strong>
              {focusedDiffRow ? ` · ${focusedDiffRow.description}` : ''}
            </span>
            {focusedDiffRow && (
              <span className="text-[13px] tabular-nums text-[var(--text-secondary)]">
                左表总计 <strong>{formatQty(focusedDiffRow.qtyA)}</strong> {focusedDiffRow.uom} ({focusedDiffRow.occurrencesA.length} 处)
                {' / '}
                右表总计 <strong>{formatQty(focusedDiffRow.qtyB)}</strong> {focusedDiffRow.uom} ({focusedDiffRow.occurrencesB.length} 处)
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {focusedDiffRow && (
              <button
                type="button"
                onClick={() => onInspectDiffRow(focusedDiffRow)}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
              >
                <SearchCheck size={14} aria-hidden="true" />
                <span>打开行号溯源抽屉</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setFocusedCanonical(null)}
              aria-label="取消联动定位"
              className="inline-flex items-center gap-1 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-transparent border-0 p-0 cursor-pointer"
            >
              <X size={14} aria-hidden="true" />
              <span>清除</span>
            </button>
          </div>
        </div>
      )}

      {/* Synchronized L2 hierarchy comparison sections */}
      {visibleSections.length === 0 ? (
        <div className="py-12 text-center border border-[var(--border-subtle)] rounded-[6px] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
          当前筛选条件下没有匹配的层级组或物料。
        </div>
      ) : (
        <div className="space-y-3">
          {visibleSections.map((sec) => {
            const isOpen = q.length > 0 || openSections.has(sec.key);
            const hasConflict = sec.conflictCountA > 0 || sec.conflictCountB > 0;

            return (
              <section
                key={sec.key}
                className="border border-[var(--border-subtle)] rounded-[6px] bg-[var(--bg-surface)] overflow-hidden"
              >
                {/* Synchronized L2 Framework Bar */}
                <div
                  onClick={() => toggleSection(sec.key)}
                  className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer select-none border-b ${
                    isOpen
                      ? 'border-[var(--border-subtle)]'
                      : 'border-transparent'
                  } ${
                    hasConflict
                      ? 'bg-[#f8fafc] border-l-[4px] border-l-[var(--status-qty)]'
                      : 'bg-[#f8fafc] border-l-[4px] border-l-[var(--accent)]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? '收起' : '展开'} 2层级组 ${sec.l2Code}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSection(sec.key);
                      }}
                      className="inline-flex items-center justify-center w-6 h-6 rounded text-[var(--text-primary)] hover:bg-[var(--bg-recessed)] border-0 bg-transparent cursor-pointer shrink-0"
                    >
                      {isOpen ? (
                        <ChevronDown size={16} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={16} aria-hidden="true" />
                      )}
                    </button>

                    <span className="font-code text-[13px] text-[var(--text-muted)] shrink-0">
                      {sec.l1Group} &gt;
                    </span>
                    <span className="font-code text-[15px] font-bold text-[var(--text-primary)] shrink-0">
                      {sec.l2Code}
                    </span>
                    <span className="text-[14px] font-medium text-[var(--text-secondary)] truncate">
                      {sec.labelZh}
                    </span>
                    <span className="font-code text-[13px] text-[var(--accent)] shrink-0">
                      {sec.location}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[13px] tabular-nums">
                    <span className="text-[var(--text-secondary)]">
                      左表 {sec.totalRowsA > 0 ? `${sec.totalRowsA - 1} 子行` : '无此组'}
                      {sec.conflictCountA > 0 && (
                        <strong className="ml-1.5 text-[var(--status-only-a)]">
                          ({sec.conflictCountA} 冲突)
                        </strong>
                      )}
                    </span>
                    <span className="text-[var(--border-strong)]">|</span>
                    <span className="text-[var(--text-secondary)]">
                      右表 {sec.totalRowsB > 0 ? `${sec.totalRowsB - 1} 子行` : '无此组'}
                      {sec.conflictCountB > 0 && (
                        <strong className="ml-1.5 text-[var(--status-only-b)]">
                          ({sec.conflictCountB} 冲突)
                        </strong>
                      )}
                    </span>
                  </div>
                </div>

                {/* Side-by-Side Original Excel Trees under this L2 group */}
                {isOpen && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-[var(--border-strong)]">
                    {/* Left Excel Tree (BOM A) */}
                    <div className="min-w-0 overflow-x-auto">
                      <div className="min-w-[480px]">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-2 px-3 py-1.5 bg-[#f1f5f9] border-b border-[var(--border-subtle)] text-[13px] font-semibold text-[var(--text-secondary)]">
                          <span>
                            BOM A · {orderLabelA} (层级 / 物料号 / 描述)
                          </span>
                          <span className="text-right">原表数量</span>
                          <span className="text-right min-w-[92px]">对比标记</span>
                          <span className="w-11 text-right">行号</span>
                        </div>

                        {!sec.nodeA || sec.nodeA.children.length === 0 ? (
                          <div className="py-5 px-4 text-[13px] text-[var(--text-muted)] bg-[var(--bg-canvas)]">
                            {sec.nodeA
                              ? `左表存在空组 ${sec.l2Code} (Row ${sec.nodeA.rowIndex})，下级无物料。`
                              : `左表无 ${sec.l2Code} 组。`}
                          </div>
                        ) : (
                          <div className="max-h-[540px] overflow-y-auto">
                            {renderTreeRows(sec.nodeA.children, 'A', 0)}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right Excel Tree (BOM B) */}
                    <div className="min-w-0 overflow-x-auto">
                      <div className="min-w-[480px]">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-2 px-3 py-1.5 bg-[#f1f5f9] border-b border-[var(--border-subtle)] text-[13px] font-semibold text-[var(--text-secondary)]">
                          <span>
                            BOM B · {orderLabelB} (层级 / 物料号 / 描述)
                          </span>
                          <span className="text-right">原表数量</span>
                          <span className="text-right min-w-[92px]">对比标记</span>
                          <span className="w-11 text-right">行号</span>
                        </div>

                        {!sec.nodeB || sec.nodeB.children.length === 0 ? (
                          <div className="py-5 px-4 text-[13px] text-[var(--text-muted)] bg-[var(--bg-canvas)]">
                            {sec.nodeB
                              ? `右表存在空组 ${sec.l2Code} (Row ${sec.nodeB.rowIndex})，下级无物料。`
                              : `右表无 ${sec.l2Code} 组。`}
                          </div>
                        ) : (
                          <div className="max-h-[540px] overflow-y-auto">
                            {renderTreeRows(sec.nodeB.children, 'B', 0)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
