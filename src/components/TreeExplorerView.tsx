import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { BomTreeNode, ParsedBom } from '../../shared/types';
import { getL2GroupInfo } from '../../shared/l2Catalog';

interface TreeExplorerViewProps {
  bomA: ParsedBom;
  bomB: ParsedBom;
  scope: 'electrical' | 'all' | 'mechanical';
}

function formatQty(val: number): string {
  if (Math.abs(val) < 1e-9) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, '');
}

function filterTreeByScopeAndQuery(
  nodes: BomTreeNode[],
  scope: 'electrical' | 'all' | 'mechanical',
  query: string
): BomTreeNode[] {
  const q = query.trim().toLowerCase();

  function filterNode(node: BomTreeNode): BomTreeNode | null {
    if (node.level === 2) {
      if (scope === 'electrical' && !node.isElectrical) return null;
      if (scope === 'mechanical' && node.isElectrical) return null;
    }

    const filteredChildren = node.children
      .map(filterNode)
      .filter((c): c is BomTreeNode => c !== null);

    if (node.level === 1 && scope !== 'all' && filteredChildren.length === 0) {
      return null;
    }

    if (!q) {
      return { ...node, children: filteredChildren };
    }

    const selfMatch =
      node.component.toLowerCase().includes(q) ||
      node.description.toLowerCase().includes(q) ||
      node.l2Group.toLowerCase().includes(q);

    if (selfMatch || filteredChildren.length > 0) {
      return { ...node, children: filteredChildren };
    }
    return null;
  }

  return nodes.map(filterNode).filter((n): n is BomTreeNode => n !== null);
}

function TreePane({
  title,
  subtitle,
  nodes,
  query,
  expandedIds,
  onToggle,
}: {
  title: string;
  subtitle: string;
  nodes: BomTreeNode[];
  query: string;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
}) {
  const q = query.trim().toLowerCase();

  const renderNodes = (list: BomTreeNode[], depth = 0) => {
    return list.map((node) => {
      const hasKids = node.children.length > 0;
      const isExpanded = q.length > 0 || expandedIds.has(node.id);
      const isMatch =
        q.length > 0 &&
        (node.component.toLowerCase().includes(q) ||
          node.description.toLowerCase().includes(q));
      const l2Info = node.level === 2 ? getL2GroupInfo(node.component) : null;

      return (
        <div key={node.id}>
          <div
            className={`flex items-center gap-2 py-1.5 px-2 border-b border-[var(--border-subtle)] text-[14px] ${
              isMatch
                ? 'bg-[#fef9c3]'
                : node.level <= 2
                  ? 'bg-[#f8fafc]'
                  : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]'
            }`}
            style={{ paddingInlineStart: `${0.5 + depth * 1.1}rem` }}
          >
            {hasKids ? (
              <button
                type="button"
                onClick={() => onToggle(node.id)}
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
              <span className="w-5 shrink-0" aria-hidden="true" />
            )}

            <span className="font-code text-[13px] text-[var(--text-muted)] w-6 shrink-0">
              L{node.level}
            </span>

            <span
              className={`font-code shrink-0 ${
                hasKids
                  ? 'font-semibold text-[var(--accent)]'
                  : 'font-medium text-[var(--text-primary)]'
              }`}
            >
              {node.component}
            </span>

            <span className="text-[var(--text-secondary)] truncate flex-1 min-w-0">
              {node.description}
              {l2Info && node.isElectrical ? ` (${l2Info.location})` : ''}
            </span>

            <span className="tabular-nums font-medium text-[var(--text-primary)] shrink-0">
              {formatQty(node.qty)} {node.uom}
            </span>

            <span className="font-code text-[13px] text-[var(--text-muted)] w-12 text-right shrink-0">
              R{node.rowIndex}
            </span>
          </div>

          {hasKids && isExpanded && renderNodes(node.children, depth + 1)}
        </div>
      );
    });
  };

  return (
    <section className="border border-[var(--border-subtle)] rounded-[6px] bg-[var(--bg-surface)] overflow-hidden flex flex-col">
      <header className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[#f8fafc] flex items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-[var(--text-primary)] m-0">
          {title}
        </h3>
        <span className="text-[13px] text-[var(--text-secondary)]">{subtitle}</span>
      </header>
      <div className="max-h-[62vh] overflow-y-auto">
        {nodes.length === 0 ? (
          <p className="p-6 text-center text-[14px] text-[var(--text-muted)]">
            无匹配的层级节点。
          </p>
        ) : (
          renderNodes(nodes)
        )}
      </div>
    </section>
  );
}

function collectDefaultExpanded(nodes: BomTreeNode[]): Set<string> {
  const ids = new Set<string>();
  const walk = (list: BomTreeNode[]) => {
    for (const n of list) {
      if (n.level <= 2) {
        ids.add(n.id);
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

function collectAllExpandable(nodes: BomTreeNode[]): Set<string> {
  const ids = new Set<string>();
  const walk = (list: BomTreeNode[]) => {
    for (const n of list) {
      if (n.children.length > 0) {
        ids.add(n.id);
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return ids;
}

export function TreeExplorerView({
  bomA,
  bomB,
  scope,
}: TreeExplorerViewProps) {
  const [query, setQuery] = useState('');
  const [expandedA, setExpandedA] = useState<Set<string>>(() =>
    collectDefaultExpanded(bomA.tree)
  );
  const [expandedB, setExpandedB] = useState<Set<string>>(() =>
    collectDefaultExpanded(bomB.tree)
  );

  const filteredA = useMemo(
    () => filterTreeByScopeAndQuery(bomA.tree, scope, query),
    [bomA.tree, scope, query]
  );
  const filteredB = useMemo(
    () => filterTreeByScopeAndQuery(bomB.tree, scope, query),
    [bomB.tree, scope, query]
  );

  const toggleIn = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="panel-section space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] m-0">
            SAP 多层级 BOM 树并排对照
          </h2>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
            蓝色加粗为包含下级子件的 S 号组，支持按物料号、描述或 2 层级组实时检索并定位 Excel 行号。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex items-center">
            <Search
              size={15}
              aria-hidden="true"
              className="absolute left-2.5 text-[var(--text-muted)] pointer-events-none"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索物料号 / S号 / 描述..."
              aria-label="搜索层级树节点"
              className="pl-8 pr-3 py-1.5 w-60 text-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[6px] text-[var(--text-primary)]"
            />
          </label>

          <div className="segmented-group" role="group" aria-label="展开或收起树节点">
            <button
              type="button"
              onClick={() => {
                setExpandedA(collectAllExpandable(bomA.tree));
                setExpandedB(collectAllExpandable(bomB.tree));
              }}
              className="segmented-option"
            >
              全部展开
            </button>
            <button
              type="button"
              onClick={() => {
                setExpandedA(collectDefaultExpanded(bomA.tree));
                setExpandedB(collectDefaultExpanded(bomB.tree));
              }}
              className="segmented-option"
            >
              收起至 2 层级
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <TreePane
          title={`BOM A: ${bomA.meta.orderNo || bomA.meta.fileName}`}
          subtitle={
            bomA.sourceStyle === 'vc-hierarchy'
              ? 'VC 选配层级 S 号结构'
              : bomA.sourceStyle === 'eplan-flat'
                ? 'EPLAN P8 导入结构'
                : '混合层级结构'
          }
          nodes={filteredA}
          query={query}
          expandedIds={expandedA}
          onToggle={(id) => toggleIn(setExpandedA, id)}
        />
        <TreePane
          title={`BOM B: ${bomB.meta.orderNo || bomB.meta.fileName}`}
          subtitle={
            bomB.sourceStyle === 'vc-hierarchy'
              ? 'VC 选配层级 S 号结构'
              : bomB.sourceStyle === 'eplan-flat'
                ? 'EPLAN P8 导入结构'
                : '混合层级结构'
          }
          nodes={filteredB}
          query={query}
          expandedIds={expandedB}
          onToggle={(id) => toggleIn(setExpandedB, id)}
        />
      </div>
    </div>
  );
}
