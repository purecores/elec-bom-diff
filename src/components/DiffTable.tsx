import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, SearchCheck } from 'lucide-react';
import type { DiffRow, DiffStatus, MaterialCategory } from '../../shared/types';

interface DiffTableProps {
  rows: DiffRow[];
  orderLabelA: string;
  orderLabelB: string;
  onSelectRow: (row: DiffRow) => void;
}

type SortColumn =
  | 'status'
  | 'component'
  | 'description'
  | 'category'
  | 'qtyA'
  | 'qtyB'
  | 'delta';

const STATUS_LABEL: Record<DiffStatus, string> = {
  only_a: '仅 BOM A',
  only_b: '仅 BOM B',
  qty_diff: '数量差异',
  moved: '跨组一致',
  match: '完全一致',
};

const STATUS_RANK: Record<DiffStatus, number> = {
  only_a: 0,
  only_b: 1,
  qty_diff: 2,
  moved: 3,
  match: 4,
};

const CATEGORY_LABEL: Record<MaterialCategory, string> = {
  core: '核心器件',
  terminal: '端子接插件',
  cable: '线缆线束',
  consumable: '辅材标识',
};

const collator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base',
});

function formatQty(val: number): string {
  if (Math.abs(val) < 1e-9) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, '');
}

function formatGroupMap(groups: Record<string, number>): string {
  const entries = Object.entries(groups);
  if (entries.length === 0) return '—';
  return entries.map(([g, q]) => `${g}:${formatQty(q)}`).join(', ');
}

export function DiffTable({
  rows,
  orderLabelA,
  orderLabelB,
  onSelectRow,
}: DiffTableProps) {
  const [sortCol, setSortCol] = useState<SortColumn | null>(null);
  const [sortDir, setSortDir] = useState<'ascending' | 'descending'>('ascending');
  const [liveStatus, setLiveStatus] = useState('');

  const handleSort = (col: SortColumn, label: string) => {
    const nextDir =
      sortCol === col && sortDir === 'ascending' ? 'descending' : 'ascending';
    setSortCol(col);
    setSortDir(nextDir);
    setLiveStatus(`已按 ${label} ${nextDir === 'ascending' ? '升序' : '降序'} 排列，共 ${rows.length} 条记录`);
  };

  const sortedRows = useMemo(() => {
    if (!sortCol) return rows;
    const factor = sortDir === 'ascending' ? 1 : -1;
    return [...rows].sort((a, b) => {
      switch (sortCol) {
        case 'status':
          return factor * (STATUS_RANK[a.status] - STATUS_RANK[b.status]);
        case 'component':
          return factor * collator.compare(a.component, b.component);
        case 'description':
          return factor * collator.compare(a.description, b.description);
        case 'category':
          return factor * collator.compare(CATEGORY_LABEL[a.category], CATEGORY_LABEL[b.category]);
        case 'qtyA':
          return factor * (a.qtyA - b.qtyA);
        case 'qtyB':
          return factor * (a.qtyB - b.qtyB);
        case 'delta':
          return factor * (a.delta - b.delta);
        default:
          return 0;
      }
    });
  }, [rows, sortCol, sortDir]);

  const renderSortIcon = (col: SortColumn) => {
    if (sortCol !== col) {
      return <ArrowUpDown size={13} aria-hidden="true" className="opacity-45 shrink-0" />;
    }
    return sortDir === 'ascending' ? (
      <ArrowUp size={13} aria-hidden="true" className="shrink-0" />
    ) : (
      <ArrowDown size={13} aria-hidden="true" className="shrink-0" />
    );
  };

  const rowClass = (status: DiffStatus): string => {
    if (status === 'only_a') return 'row-only-a';
    if (status === 'only_b') return 'row-only-b';
    if (status === 'qty_diff') return 'row-qty-diff';
    return '';
  };

  return (
    <div>
      <div role="status" className="sr-only">
        {liveStatus}
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-labelledby="diff-table-caption"
        className="table-region"
      >
        <table className="bom-table">
          <caption id="diff-table-caption" className="sr-only">
            电气 BOM 物料差异对比表（{orderLabelA} 对比 {orderLabelB}）
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                aria-sort={sortCol === 'status' ? sortDir : undefined}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('status', '差异状态')}
                >
                  <span>状态</span>
                  {renderSortIcon('status')}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={sortCol === 'component' ? sortDir : undefined}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('component', '物料号')}
                >
                  <span>物料号 (B列)</span>
                  {renderSortIcon('component')}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={sortCol === 'description' ? sortDir : undefined}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('description', '物料描述')}
                >
                  <span>物料描述与规格</span>
                  {renderSortIcon('description')}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={sortCol === 'category' ? sortDir : undefined}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('category', '分类')}
                >
                  <span>分类</span>
                  {renderSortIcon('category')}
                </button>
              </th>
              <th
                scope="col"
                className="col-num"
                aria-sort={sortCol === 'qtyA' ? sortDir : undefined}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('qtyA', orderLabelA)}
                >
                  <span>{orderLabelA}</span>
                  {renderSortIcon('qtyA')}
                </button>
              </th>
              <th
                scope="col"
                className="col-num"
                aria-sort={sortCol === 'qtyB' ? sortDir : undefined}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('qtyB', orderLabelB)}
                >
                  <span>{orderLabelB}</span>
                  {renderSortIcon('qtyB')}
                </button>
              </th>
              <th
                scope="col"
                className="col-num"
                aria-sort={sortCol === 'delta' ? sortDir : undefined}
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => handleSort('delta', '差值')}
                >
                  <span>差值 (B-A)</span>
                  {renderSortIcon('delta')}
                </button>
              </th>
              <th scope="col">2 层级组分布 (A / B)</th>
              <th scope="col">溯源</th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-[var(--text-secondary)]">
                  当前筛选条件下无匹配物料记录，请调整筛选条件或搜索关键词。
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => {
                const deltaSign =
                  row.delta > 1e-6 ? '+' : row.delta < -1e-6 ? '' : '';
                const deltaColor =
                  row.delta > 1e-6
                    ? 'text-[var(--status-only-b)] font-semibold'
                    : row.delta < -1e-6
                      ? 'text-[var(--status-only-a)] font-semibold'
                      : 'text-[var(--text-muted)]';

                return (
                  <tr
                    key={row.key}
                    className={`${rowClass(row.status)} cursor-pointer`}
                    onClick={() => onSelectRow(row)}
                  >
                    <td>
                      <span className={`status-cell status-${row.status}`}>
                        {STATUS_LABEL[row.status]}
                      </span>
                    </td>
                    <td>
                      <div className="font-code font-medium text-[var(--text-primary)]">
                        {row.component}
                      </div>
                      {row.isKit && (
                        <div className="text-[13px] text-[var(--accent)]">
                          共享套件 S 号
                        </div>
                      )}
                      {row.substituteApplied && (
                        <div className="text-[13px] text-[var(--status-qty)]">
                          替换: {row.substituteApplied}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="text-[var(--text-primary)] max-w-[340px]">
                        {row.description || '(无描述)'}
                      </div>
                      {row.size && row.size !== row.description && (
                        <div className="text-[13px] text-[var(--text-muted)] truncate max-w-[340px]">
                          {row.size}
                        </div>
                      )}
                    </td>
                    <td
                      className={
                        row.category === 'core'
                          ? 'font-medium text-[var(--text-primary)] whitespace-nowrap'
                          : 'text-[var(--text-secondary)] whitespace-nowrap'
                      }
                    >
                      {CATEGORY_LABEL[row.category]}
                    </td>
                    <td className="text-right tabular-nums whitespace-nowrap">
                      <span className="font-medium">{formatQty(row.qtyA)}</span>{' '}
                      <span className="text-[13px] text-[var(--text-muted)]">
                        {row.uom}
                      </span>
                    </td>
                    <td className="text-right tabular-nums whitespace-nowrap">
                      <span className="font-medium">{formatQty(row.qtyB)}</span>{' '}
                      <span className="text-[13px] text-[var(--text-muted)]">
                        {row.uom}
                      </span>
                    </td>
                    <td className={`text-right tabular-nums whitespace-nowrap ${deltaColor}`}>
                      {Math.abs(row.delta) < 1e-6
                        ? '0'
                        : `${deltaSign}${formatQty(row.delta)}`}
                    </td>
                    <td className="text-[13px] font-code text-[var(--text-secondary)] max-w-[260px]">
                      <div className="truncate" title={`BOM A: ${formatGroupMap(row.groupsA)}`}>
                        A: {formatGroupMap(row.groupsA)}
                      </div>
                      <div className="truncate" title={`BOM B: ${formatGroupMap(row.groupsB)}`}>
                        B: {formatGroupMap(row.groupsB)}
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectRow(row);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[13px] font-medium whitespace-nowrap text-[var(--accent)] hover:bg-[var(--accent-tint)] rounded border border-transparent hover:border-[var(--border-subtle)] cursor-pointer transition-colors duration-150"
                        aria-label={`查看物料 ${row.component} 的 SAP 行号与 S 号溯源`}
                      >
                        <SearchCheck size={14} aria-hidden="true" />
                        <span>明细</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
