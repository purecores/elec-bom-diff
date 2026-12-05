import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Search,
  SearchCheck,
} from 'lucide-react';
import type {
  ComparisonScope,
  DiffRow,
  ReallocatedBomNode,
  ReallocatedL2Section,
  ReallocationResult,
  SurplusPoolItem,
} from '../../shared/types';

interface ReallocatedDiffViewProps {
  result: ReallocationResult;
  diffRows: DiffRow[];
  orderLabelA: string;
  orderLabelB: string;
  scope: ComparisonScope;
  allowCrossGroup: boolean;
  applySubstitutes: boolean;
  templateSide: 'A' | 'B';
  onChangeScope: (scope: ComparisonScope) => void;
  onToggleCrossGroup: (enabled: boolean) => void;
  onToggleSubstitutes: (enabled: boolean) => void;
  onChangeTemplateSide: (side: 'A' | 'B') => void;
  onExportReallocated: () => void;
  onInspectDiffRow: (row: DiffRow) => void;
}

function formatQty(val: number): string {
  if (Math.abs(val) < 1e-9) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, '');
}

function formatExcelLevel(level: number): string {
  return `${'.'.repeat(Math.min(level, 7))}${level}`;
}

function nodeHasShortage(node: ReallocatedBomNode): boolean {
  return (
    node.reallocStatus === 'missing' ||
    node.reallocStatus === 'partial_shortage' ||
    node.subtreeShortageCount > 0
  );
}

function nodeMatchesQuery(node: ReallocatedBomNode, q: string): boolean {
  if (!q) return true;
  if (
    node.component.toLowerCase().includes(q) ||
    node.canonicalComponent.toLowerCase().includes(q) ||
    node.description.toLowerCase().includes(q) ||
    node.l2Group.toLowerCase().includes(q) ||
    `r${node.rowIndex}`.includes(q) ||
    node.sources.some(
      (s) =>
        s.sourceL2.toLowerCase().includes(q) ||
        `r${s.sourceRowIndex}`.includes(q)
    )
  ) {
    return true;
  }
  return node.children.some((ch) => nodeMatchesQuery(ch, q));
}

function surplusMatchesQuery(item: SurplusPoolItem, q: string): boolean {
  if (!q) return true;
  return (
    item.component.toLowerCase().includes(q) ||
    item.canonicalComponent.toLowerCase().includes(q) ||
    item.description.toLowerCase().includes(q) ||
    item.l2Group.toLowerCase().includes(q) ||
    `r${item.rowIndex}`.includes(q)
  );
}

function collectPresetIds(
  sections: ReallocatedL2Section[],
  preset: 'L2' | 'L3' | 'L4' | 'ALL' | 'DIFF'
): { sectionsOpen: Set<string>; nodesOpen: Set<string>; surplusOpen: Set<string> } {
  const sectionsOpen = new Set<string>();
  const nodesOpen = new Set<string>();
  const surplusOpen = new Set<string>();

  const walkLevel = (node: ReallocatedBomNode | null, maxLevel: number) => {
    if (!node) return;
    if (node.children.length > 0 && node.level < maxLevel) {
      nodesOpen.add(node.id);
    }
    for (const ch of node.children) walkLevel(ch, maxLevel);
  };

  const walkDiff = (node: ReallocatedBomNode | null) => {
    if (!node) return;
    if (node.children.length > 0 && node.subtreeShortageCount > 0) {
      nodesOpen.add(node.id);
      for (const ch of node.children) walkDiff(ch);
    }
  };

  for (const sec of sections) {
    if (preset === 'DIFF') {
      if (sec.shortageCount > 0 || sec.surplusCount > 0) {
        sectionsOpen.add(sec.key);
        walkDiff(sec.templateNode);
        if (sec.surplusCount > 0) {
          surplusOpen.add(sec.key);
        }
      }
      continue;
    }

    const maxLevel =
      preset === 'L2' ? 2 : preset === 'L3' ? 3 : preset === 'L4' ? 4 : 99;
    if (maxLevel >= 3) {
      sectionsOpen.add(sec.key);
      if (sec.surplusCount > 0 && maxLevel >= 4) {
        surplusOpen.add(sec.key);
      }
    }
    walkLevel(sec.templateNode, maxLevel);
  }

  return { sectionsOpen, nodesOpen, surplusOpen };
}

export function ReallocatedDiffView({
  result,
  diffRows,
  orderLabelA,
  orderLabelB,
  scope,
  allowCrossGroup,
  applySubstitutes,
  templateSide,
  onChangeScope,
  onToggleCrossGroup,
  onToggleSubstitutes,
  onChangeTemplateSide,
  onExportReallocated,
  onInspectDiffRow,
}: ReallocatedDiffViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyDiffs, setOnlyDiffs] = useState(false);
  const [activePreset, setActivePreset] = useState<string>('DIFF');

  const [openSections, setOpenSections] = useState<Set<string>>(
    () => collectPresetIds(result.sections, 'DIFF').sectionsOpen
  );
  const [openNodes, setOpenNodes] = useState<Set<string>>(
    () => collectPresetIds(result.sections, 'DIFF').nodesOpen
  );
  const [openSurplus, setOpenSurplus] = useState<Set<string>>(
    () => collectPresetIds(result.sections, 'DIFF').surplusOpen
  );

  useEffect(() => {
    const init = collectPresetIds(result.sections, 'DIFF');
    setOpenSections(init.sectionsOpen);
    setOpenNodes(init.nodesOpen);
    setOpenSurplus(init.surplusOpen);
    setActivePreset('DIFF');
  }, [result]);

  const diffByCanonical = useMemo(() => {
    const map = new Map<string, DiffRow>();
    for (const r of diffRows) {
      if (!map.has(r.component)) map.set(r.component, r);
    }
    return map;
  }, [diffRows]);

  const templateLabel = templateSide === 'A' ? orderLabelA : orderLabelB;
  const sourceLabel = templateSide === 'A' ? orderLabelB : orderLabelA;

  const applyPreset = (preset: 'L2' | 'L3' | 'L4' | 'ALL' | 'DIFF') => {
    setActivePreset(preset);
    const next = collectPresetIds(result.sections, preset);
    setOpenSections(next.sectionsOpen);
    setOpenNodes(next.nodesOpen);
    setOpenSurplus(next.surplusOpen);
  };

  const toggleSet = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string
  ) => {
    setActivePreset('');
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const q = searchQuery.trim().toLowerCase();

  const visibleSections = useMemo(() => {
    return result.sections.filter((sec) => {
      if (onlyDiffs && sec.shortageCount === 0 && sec.surplusCount === 0) {
        return false;
      }
      if (!q) return true;
      const headHit =
        sec.l2Code.toLowerCase().includes(q) ||
        sec.labelZh.toLowerCase().includes(q) ||
        sec.location.toLowerCase().includes(q);
      if (headHit) return true;
      const treeHit = sec.templateNode
        ? nodeMatchesQuery(sec.templateNode, q)
        : false;
      const surplusHit = sec.surplusItems.some((s) => surplusMatchesQuery(s, q));
      return treeHit || surplusHit;
    });
  }, [result.sections, onlyDiffs, q]);

  const renderSourceProvenance = (node: ReallocatedBomNode) => {
    if (node.reallocStatus === 'missing') {
      return (
        <span className="status-cell status-only_a">
          缺失 (差 {formatQty(node.shortageQty)})
        </span>
      );
    }
    if (node.reallocStatus === 'partial_shortage') {
      const refs = node.sources
        .map((s) =>
          s.isCrossGroup ? `${s.sourceL2} R${s.sourceRowIndex}` : `R${s.sourceRowIndex}`
        )
        .join(', ');
      return (
        <span
          className="status-cell status-qty_diff"
          title={`已分配 ${formatQty(node.allocatedQty)} (来自 ${refs})，仍缺 ${formatQty(node.shortageQty)}`}
        >
          短缺 -{formatQty(node.shortageQty)} · {refs}
        </span>
      );
    }
    if (node.reallocStatus === 'exact_cross_group') {
      const crossRef = node.sources.find((s) => s.isCrossGroup) ?? node.sources[0];
      const fullTitle = node.sources
        .map((s) => `${s.sourceL2} R${s.sourceRowIndex} (${formatQty(s.allocatedQty)})`)
        .join(' + ');
      return (
        <span className="status-cell status-moved" title={`重分配来源: ${fullTitle}`}>
          跨组调拨 ← {crossRef.sourceL2} R{crossRef.sourceRowIndex}
        </span>
      );
    }
    if (node.reallocStatus === 'exact_same_group') {
      const refs = node.sources.map((s) => `R${s.sourceRowIndex}`).join(',');
      return (
        <span
          className="text-[13px] font-code text-[var(--status-only-b)]"
          title={`同组满额核销，来自对侧 ${refs}`}
        >
          ✓ 同组 ({refs})
        </span>
      );
    }

    // Parent S-number rollup bar
    if (node.subtreeLeafCount === 0) {
      return <span className="text-[13px] text-[var(--text-muted)]">空节点</span>;
    }
    const pct = Math.round(
      (node.subtreeFullMatchCount / node.subtreeLeafCount) * 100
    );
    if (node.subtreeShortageCount > 0) {
      return (
        <div className="inline-flex items-center gap-2">
          <div className="w-16 h-1.5 rounded-full bg-[var(--bg-recessed)] overflow-hidden shrink-0">
            <div
              className="h-full bg-[#d97706]"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="status-cell status-only_a">
            缺 {node.subtreeShortageCount} 项 ({node.subtreeFullMatchCount}/{node.subtreeLeafCount})
          </span>
        </div>
      );
    }
    if (node.subtreeCrossGroupCount > 0) {
      return (
        <span className="status-cell status-moved">
          100% 满额 (含 {node.subtreeCrossGroupCount} 跨组)
        </span>
      );
    }
    return (
      <span className="text-[13px] font-medium text-[var(--status-only-b)]">
        ✓ 100% 满额 ({node.subtreeLeafCount}/{node.subtreeLeafCount})
      </span>
    );
  };

  const renderNodes = (
    nodes: ReallocatedBomNode[],
    depth: number
  ): React.ReactNode => {
    return nodes.map((node) => {
      if (onlyDiffs && !nodeHasShortage(node)) return null;
      if (q && !nodeMatchesQuery(node, q)) return null;

      const hasKids = node.children.length > 0;
      const isExpanded = q.length > 0 || openNodes.has(node.id);
      const isDirectHit =
        q.length > 0 &&
        (node.component.toLowerCase().includes(q) ||
          node.description.toLowerCase().includes(q));
      const matchedDiff = diffByCanonical.get(node.canonicalComponent);

      let rowBg = 'bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]';
      let stripe = 'border-l-[3px] border-l-transparent';

      if (isDirectHit) {
        rowBg = 'bg-[#fef9c3]';
      } else if (node.reallocStatus === 'missing') {
        rowBg = 'bg-[#fff5f5] hover:bg-[#fee2e2]';
        stripe = 'border-l-[3px] border-l-[var(--status-only-a)]';
      } else if (node.reallocStatus === 'partial_shortage') {
        rowBg = 'bg-[#fffbeb] hover:bg-[#fef3c7]';
        stripe = 'border-l-[3px] border-l-[var(--status-qty)]';
      } else if (node.reallocStatus === 'exact_cross_group') {
        rowBg = 'bg-[#f8fbff] hover:bg-[#eff6ff]';
        stripe = 'border-l-[3px] border-l-[var(--status-moved)]';
      } else if (hasKids && node.subtreeShortageCount > 0) {
        rowBg = 'bg-[#fafcff] hover:bg-[var(--bg-hover)]';
        stripe = 'border-l-[3px] border-l-[#d97706]';
      }

      const delta = hasKids ? 0 : node.allocatedQty - node.needQty;

      return (
        <div key={node.id}>
          <div
            onClick={() => {
              if (hasKids) toggleSet(setOpenNodes, node.id);
              else if (matchedDiff) onInspectDiffRow(matchedDiff);
            }}
            className={`grid grid-cols-[minmax(280px,1.7fr)_90px_100px_76px_minmax(190px,1fr)_54px] items-center gap-2 py-1.5 pr-3 border-b border-[var(--border-subtle)] cursor-pointer transition-colors duration-150 ${rowBg} ${stripe}`}
            style={{ paddingInlineStart: `${0.5 + depth * 1.15}rem` }}
          >
            {/* VC Hierarchy: Chevron + Excel Level + Component + Description */}
            <div className="flex items-center gap-1.5 min-w-0">
              {hasKids ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSet(setOpenNodes, node.id);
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

              <span className="font-code text-[13px] text-[var(--text-muted)] shrink-0">
                {formatExcelLevel(node.level)}
              </span>

              <span
                className={`font-code text-[13px] shrink-0 ${
                  hasKids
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

            {/* Template (VC) Qty */}
            <div className="text-right tabular-nums text-[13px] whitespace-nowrap">
              <span className="font-semibold text-[var(--text-primary)]">
                {formatQty(node.qty)}
              </span>{' '}
              <span className="text-[var(--text-muted)]">{node.uom}</span>
            </div>

            {/* Reallocated (EPLAN) Qty ON THE EXACT SAME ROW */}
            <div className="text-right tabular-nums text-[13px] whitespace-nowrap">
              {hasKids ? (
                <span className="text-[var(--text-muted)]">—</span>
              ) : (
                <>
                  <span
                    className={
                      node.shortageQty > 1e-6
                        ? 'font-bold text-[var(--status-only-a)]'
                        : 'font-semibold text-[var(--status-only-b)]'
                    }
                  >
                    {formatQty(node.allocatedQty)}
                  </span>{' '}
                  <span className="text-[var(--text-muted)]">{node.uom}</span>
                </>
              )}
            </div>

            {/* Delta */}
            <div className="text-right tabular-nums text-[13px] whitespace-nowrap">
              {hasKids ? (
                <span className="text-[var(--text-muted)]">—</span>
              ) : Math.abs(delta) < 1e-6 ? (
                <span className="text-[var(--text-muted)]">0</span>
              ) : (
                <span className="font-bold text-[var(--status-only-a)]">
                  {formatQty(delta)}
                </span>
              )}
            </div>

            {/* Status & Source Provenance */}
            <div className="min-w-0 truncate">{renderSourceProvenance(node)}</div>

            {/* Original VC Row + Trace trigger */}
            <div className="flex items-center justify-end gap-1 font-code text-[13px] text-[var(--text-muted)]">
              <span title={`基准原表第 ${node.rowIndex} 行`}>R{node.rowIndex}</span>
              {!hasKids && matchedDiff && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInspectDiffRow(matchedDiff);
                  }}
                  aria-label={`查看 ${node.component} 完整溯源`}
                  className="inline-flex items-center justify-center p-0.5 text-[var(--accent)] hover:bg-[var(--accent-tint)] rounded border-0 bg-transparent cursor-pointer"
                >
                  <SearchCheck size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {hasKids && isExpanded && renderNodes(node.children, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="space-y-4">
      {/* Explanation & High-Impact Allocation Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[6px] bg-[#f8fafc] border border-[var(--border-subtle)] text-[14px]">
        <div className="space-y-0.5">
          <div className="font-semibold text-[var(--text-primary)]">
            已将 <span className="font-code text-[#0f766e]">{sourceLabel}</span> 的物料池按{' '}
            <span className="font-code text-[var(--accent)]">{templateLabel}</span> 的原 Excel 层级与 S 号顺序重分配核销
          </div>
          <div className="text-[13px] text-[var(--text-secondary)] tabular-nums">
            基准共 <strong>{result.summary.totalTemplateLeaves}</strong> 叶子行：
            <strong className="text-[var(--status-only-b)]">
              {' '}{result.summary.sameGroupFullCount} 行同组满额
            </strong>
            ，
            <strong className="text-[var(--status-moved)]">
              {result.summary.crossGroupFullCount} 行跨组调拨满额
            </strong>
            （总核销率 <strong>{result.summary.fulfillmentRate.toFixed(1)}%</strong>），
            <strong className="text-[var(--status-only-a)]">
              仅 {result.summary.shortageRowCount} 行短缺/缺失
            </strong>
            ；对侧剩余未被消耗的{' '}
            <strong className="text-[var(--status-only-b)]">
              {result.summary.surplusItemCount} 项余量/多出物料
            </strong>{' '}
            已自动归类至对应 2 层级组底部。
          </div>
        </div>

        <button
          type="button"
          onClick={onExportReallocated}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-[var(--accent)] bg-[var(--bg-surface)] hover:bg-[var(--accent-tint)] border border-[var(--accent)] rounded-[6px] cursor-pointer transition-colors duration-150 shrink-0"
        >
          <Download size={14} aria-hidden="true" />
          <span>导出重分配对照表 (.xlsx)</span>
        </button>
      </div>

      {/* Controls row 1: Level presets + Template side selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)] min-w-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0 max-w-full">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            展开层级:
          </span>
          <div
            className="segmented-group"
            role="group"
            aria-label="按层级展开或收回重分配对比树"
          >
            {(
              [
                ['DIFF', '仅展开差异分支'],
                ['L2', '收起至 2 层'],
                ['L3', '展开到 3 层 (S号)'],
                ['L4', '展开到 4 层'],
                ['ALL', '全部展开'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={activePreset === id}
                data-active={activePreset === id}
                onClick={() => applyPreset(id)}
                className="segmented-option"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <span className="text-[13px] text-[var(--text-secondary)]">排布模板:</span>
          <div
            className="segmented-group"
            role="radiogroup"
            aria-label="选择按哪份 BOM 的层级结构排布"
          >
            <button
              type="button"
              role="radio"
              aria-checked={templateSide === 'A'}
              onClick={() => onChangeTemplateSide('A')}
              className="segmented-option"
            >
              按 BOM A ({orderLabelA}) 排布
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={templateSide === 'B'}
              onClick={() => onChangeTemplateSide('B')}
              className="segmented-option"
            >
              按 BOM B ({orderLabelB}) 排布
            </button>
          </div>
        </div>
      </div>

      {/* Controls row 2: Search + Scope + Toggles */}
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
            aria-label="在重分配对照表中搜索"
            className="w-full pl-9 pr-3 py-1.5 text-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[6px] text-[var(--text-primary)]"
          />
        </label>

        <select
          aria-label="BOM 范围"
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
            checked={onlyDiffs}
            onChange={(e) => {
              const checked = e.target.checked;
              setOnlyDiffs(checked);
              if (checked) applyPreset('DIFF');
            }}
            className="w-4 h-4 accent-[var(--accent)]"
          />
          <span>仅看短缺与多出 (隐藏满额行)</span>
        </label>

        <label className="inline-flex items-center gap-2 px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[6px] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={allowCrossGroup}
            onChange={(e) => onToggleCrossGroup(e.target.checked)}
            className="w-4 h-4 accent-[var(--accent)]"
          />
          <span>允许跨 2 层级组调拨核销</span>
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
      </div>

      {/* Unified Row-Aligned Reallocated Tree Table per L2 Group */}
      {visibleSections.length === 0 ? (
        <div className="py-12 text-center border border-[var(--border-subtle)] rounded-[6px] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
          当前筛选条件下无匹配物料或差异记录。
        </div>
      ) : (
        <div className="space-y-3">
          {visibleSections.map((sec) => {
            const isOpen = q.length > 0 || openSections.has(sec.key);
            const filteredSurplus = sec.surplusItems.filter((item) =>
              surplusMatchesQuery(item, q)
            );
            const isSurplusOpen = q.length > 0 || openSurplus.has(sec.key);
            const hasIssues = sec.shortageCount > 0 || sec.surplusCount > 0;

            return (
              <section
                key={sec.key}
                className="border border-[var(--border-subtle)] rounded-[6px] bg-[var(--bg-surface)] overflow-hidden"
              >
                {/* L2 Section Header */}
                <div
                  onClick={() => toggleSet(setOpenSections, sec.key)}
                  className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer select-none border-b ${
                    isOpen ? 'border-[var(--border-subtle)]' : 'border-transparent'
                  } ${
                    hasIssues
                      ? 'bg-[#f8fafc] border-l-[4px] border-l-[#d97706]'
                      : 'bg-[#f8fafc] border-l-[4px] border-l-[#0f766e]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? '收起' : '展开'} ${sec.l2Code}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSet(setOpenSections, sec.key);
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
                      基准 {sec.leafCount} 行 (满额 {sec.sameGroupFullCount + sec.crossGroupFullCount})
                    </span>
                    {sec.shortageCount > 0 && (
                      <span className="status-cell status-only_a">
                        短缺/缺失 {sec.shortageCount}
                      </span>
                    )}
                    {sec.surplusCount > 0 && (
                      <span className="status-cell status-only_b">
                        对侧多出/余量 {sec.surplusCount}
                      </span>
                    )}
                    {sec.shortageCount === 0 && sec.surplusCount === 0 && (
                      <span className="text-[var(--status-only-b)] font-medium">
                        ✓ 完全一致
                      </span>
                    )}
                  </div>
                </div>

                {/* Horizontally Aligned Reallocated Table */}
                {isOpen && (
                  <div className="overflow-x-auto">
                    <div className="min-w-[820px]">
                      <div className="grid grid-cols-[minmax(280px,1.7fr)_90px_100px_76px_minmax(190px,1fr)_54px] gap-2 px-3 py-1.5 bg-[#f1f5f9] border-b border-[var(--border-subtle)] text-[13px] font-semibold text-[var(--text-secondary)]">
                        <span>
                          按 {templateLabel} 原始层级排布 (A列层级 / B列物料与S号 / C列描述)
                        </span>
                        <span className="text-right">基准数量</span>
                        <span className="text-right">重分配 ({sourceLabel.split('/')[0]})</span>
                        <span className="text-right">差值</span>
                        <span>核销状态与来源行号</span>
                        <span className="text-right">原行</span>
                      </div>

                      {sec.templateNode && sec.templateNode.children.length > 0 ? (
                        <div>{renderNodes(sec.templateNode.children, 0)}</div>
                      ) : (
                        <div className="py-3.5 px-4 text-[13px] text-[var(--text-muted)] border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                          基准表在此 2 层级组下无物料行。
                        </div>
                      )}

                      {/* Leftover Surplus / Extra EPLAN items belonging to this L2 group */}
                      {filteredSurplus.length > 0 && (
                        <div className="bg-[#f0fdfa] border-t border-[var(--status-only-b-border)]">
                          <div
                            onClick={() => toggleSet(setOpenSurplus, sec.key)}
                            className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer select-none border-b border-[var(--status-only-b-border)]"
                          >
                            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--status-only-b)]">
                              {isSurplusOpen ? (
                                <ChevronDown size={15} aria-hidden="true" />
                              ) : (
                                <ChevronRight size={15} aria-hidden="true" />
                              )}
                              <span>
                                + {sourceLabel} 在 {sec.l2Code} 组额外多出 / 未被基准消耗的余量 ({filteredSurplus.length} 项)
                              </span>
                            </div>
                            <span className="text-[13px] text-[var(--text-secondary)]">
                              点击展开查看多出物料与原行号
                            </span>
                          </div>

                          {isSurplusOpen && (
                            <div>
                              {filteredSurplus.map((item) => {
                                const matchedDiff = diffByCanonical.get(
                                  item.canonicalComponent
                                );
                                return (
                                  <div
                                    key={item.id}
                                    onClick={() => {
                                      if (matchedDiff) onInspectDiffRow(matchedDiff);
                                    }}
                                    className="grid grid-cols-[minmax(280px,1.7fr)_90px_100px_76px_minmax(190px,1fr)_54px] items-center gap-2 py-1.5 pl-8 pr-3 border-b border-[var(--status-only-b-border)] last:border-b-0 border-l-[3px] border-l-[var(--status-only-b)] bg-[#f7fefc] hover:bg-[#e6fffa] cursor-pointer transition-colors duration-150"
                                  >
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="font-code text-[13px] text-[var(--status-only-b)] font-semibold shrink-0">
                                        +
                                      </span>
                                      <span className="font-code text-[13px] font-medium text-[var(--text-primary)] shrink-0">
                                        {item.component}
                                      </span>
                                      <span
                                        className="text-[13px] text-[var(--text-secondary)] truncate min-w-0"
                                        title={item.description}
                                      >
                                        {item.description}
                                      </span>
                                    </div>

                                    <div className="text-right tabular-nums text-[13px] text-[var(--text-muted)]">
                                      0 {item.uom}
                                    </div>

                                    <div className="text-right tabular-nums text-[13px] font-semibold text-[var(--status-only-b)] whitespace-nowrap">
                                      +{formatQty(item.surplusQty)}{' '}
                                      <span className="font-normal text-[var(--text-muted)]">
                                        {item.uom}
                                      </span>
                                    </div>

                                    <div className="text-right tabular-nums text-[13px] font-bold text-[var(--status-only-b)]">
                                      +{formatQty(item.surplusQty)}
                                    </div>

                                    <div className="min-w-0 truncate">
                                      <span className="status-cell status-only_b">
                                        {item.isCompletelyExtra
                                          ? '仅对侧新增'
                                          : `余量多出 (原 ${formatQty(item.originalQty)})`}
                                      </span>
                                    </div>

                                    <div className="text-right font-code text-[13px] text-[var(--text-muted)]">
                                      R{item.rowIndex}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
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
