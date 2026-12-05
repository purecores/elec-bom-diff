import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  SubstituteRule,
  VcChecklistData,
  VcCrossCheckSummary,
} from '../../shared/types';

interface VcChecklistViewProps {
  vcList: VcChecklistData | null;
  vcCheck: VcCrossCheckSummary | null;
  orderLabelA: string;
  orderLabelB: string;
  substitutes: SubstituteRule[];
  applySubstitutes: boolean;
  onToggleApplySubstitutes: (enabled: boolean) => void;
  onUpdateSubstitutes: (rules: SubstituteRule[]) => void;
}

const VC_STATUS_LABEL = {
  ok: '已选配且在 BOM A',
  missing_in_a: '已选配但 BOM A 缺失',
  extra_unselected_in_a: '未选配但出现在 BOM A',
  unselected: '未选配 (已隐藏)',
} as const;

export function VcChecklistView({
  vcList,
  vcCheck,
  orderLabelA,
  orderLabelB,
  substitutes,
  applySubstitutes,
  onToggleApplySubstitutes,
  onUpdateSubstitutes,
}: VcChecklistViewProps) {
  const [vcFilter, setVcFilter] = useState<'selected' | 'issues' | 'all'>('selected');
  const [fromCode, setFromCode] = useState('');
  const [toCode, setToCode] = useState('');
  const [note, setNote] = useState('');

  const filteredVcRows = useMemo(() => {
    if (!vcCheck) return [];
    if (vcFilter === 'selected') {
      return vcCheck.rows.filter((r) => r.vcItem.selected);
    }
    if (vcFilter === 'issues') {
      return vcCheck.rows.filter(
        (r) =>
          r.status === 'missing_in_a' || r.status === 'extra_unselected_in_a'
      );
    }
    return vcCheck.rows;
  }, [vcCheck, vcFilter]);

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const f = fromCode.trim();
    const t = toCode.trim();
    if (!f || !t || f === t) return;
    onUpdateSubstitutes([
      ...substitutes,
      { fromMaterial: f, toMaterial: t, note: note.trim() || `${f} -> ${t}`, enabled: true },
    ]);
    setFromCode('');
    setToCode('');
    setNote('');
  };

  const handleToggleRule = (index: number) => {
    onUpdateSubstitutes(
      substitutes.map((r, i) => (i === index ? { ...r, enabled: !r.enabled } : r))
    );
  };

  const handleDeleteRule = (index: number) => {
    onUpdateSubstitutes(substitutes.filter((_, i) => i !== index));
  };

  return (
    <div className="panel-section space-y-8">
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] m-0">
              VC 选配清单 3 层级 S 号核对
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0 max-w-[65ch]">
              {vcList
                ? `数据源: ${vcList.fileName} (${vcList.sheetName})，共解析 ${vcCheck?.totalVcItems ?? 0} 条 3 层级 S 号配置，其中已筛选启用 ${vcCheck?.selectedCount ?? 0} 条，匹配 BOM A 共 ${vcCheck?.matchedInBomA ?? 0} 条。`
                : '暂未加载 VC 清单文件，可通过右上角导入 Excel (.xlsx) 的 VC 工作表进行核对。'}
            </p>
          </div>

          {vcCheck && (
            <div className="segmented-group" role="radiogroup" aria-label="VC 清单筛选">
              <button
                type="button"
                role="radio"
                aria-checked={vcFilter === 'selected'}
                onClick={() => setVcFilter('selected')}
                className="segmented-option"
              >
                已筛选 ({vcCheck.selectedCount})
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={vcFilter === 'issues'}
                onClick={() => setVcFilter('issues')}
                className="segmented-option"
              >
                核对异常 ({vcCheck.missingInBomA + vcCheck.extraUnselectedInBomA})
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={vcFilter === 'all'}
                onClick={() => setVcFilter('all')}
                className="segmented-option"
              >
                全部 S 号 ({vcCheck.totalVcItems})
              </button>
            </div>
          )}
        </div>

        {vcCheck && (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="vc-table-caption"
            className="table-region"
          >
            <table className="bom-table">
              <caption id="vc-table-caption" className="sr-only">
                VC 选配清单 S 号与 SAP BOM 核对表
              </caption>
              <thead>
                <tr>
                  <th scope="col">核对结果</th>
                  <th scope="col">2 层级组</th>
                  <th scope="col">Pos</th>
                  <th scope="col">3 层级 S 号 (C列)</th>
                  <th scope="col">S 号描述 (D列)</th>
                  <th scope="col" className="text-right">{orderLabelA}</th>
                  <th scope="col" className="text-right">{orderLabelB}</th>
                </tr>
              </thead>
              <tbody>
                {filteredVcRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[var(--text-muted)]">
                      当前视图下无 VC 异常记录。
                    </td>
                  </tr>
                ) : (
                  filteredVcRows.map((entry, idx) => {
                    const statusStyle =
                      entry.status === 'ok'
                        ? 'status-only_b'
                        : entry.status === 'missing_in_a'
                          ? 'status-only_a'
                          : entry.status === 'extra_unselected_in_a'
                            ? 'status-qty_diff'
                            : 'status-match';

                    return (
                      <tr key={`${entry.vcItem.rowIndex}-${idx}`}>
                        <td>
                          <span className={`status-cell ${statusStyle}`}>
                            {VC_STATUS_LABEL[entry.status]}
                          </span>
                        </td>
                        <td className="font-code text-[13px] font-medium text-[var(--accent)]">
                          {entry.vcItem.l2Group}
                        </td>
                        <td className="tabular-nums text-[var(--text-muted)]">
                          {entry.vcItem.position || '—'}
                        </td>
                        <td className="font-code font-medium text-[var(--text-primary)]">
                          {entry.vcItem.sNumber}
                        </td>
                        <td className="text-[var(--text-secondary)]">
                          {entry.vcItem.description}
                        </td>
                        <td className="text-right tabular-nums">
                          {entry.inBomA ? `${entry.qtyA} PC` : '—'}
                        </td>
                        <td className="text-right tabular-nums">
                          {entry.inBomB ? `${entry.qtyB} PC` : '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="border-t border-[var(--border-subtle)] pt-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] m-0">
              呆滞物料与 1:1 替代料映射规则
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0 max-w-[65ch]">
              自动提取自 VC 工作表底部的 1:1 替换清单，开启后对比引擎会将原物料号自动归一化为替代物料号再汇总数量。
            </p>
          </div>

          <label className="inline-flex items-center gap-2.5 text-[14px] font-medium text-[var(--text-primary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={applySubstitutes}
              onChange={(e) => onToggleApplySubstitutes(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)]"
            />
            <span>对比时启用 1:1 替代归一化</span>
          </label>
        </div>

        <div className="border border-[var(--border-subtle)] rounded-[6px] bg-[var(--bg-surface)] overflow-hidden">
          <table className="w-full border-collapse text-left text-[14px]">
            <thead>
              <tr className="bg-[#f8fafc] border-b border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)]">
                <th className="py-2.5 px-3 font-semibold w-14">启用</th>
                <th className="py-2.5 px-3 font-semibold">原物料号</th>
                <th className="py-2.5 px-3 font-semibold">1:1 替代物料号</th>
                <th className="py-2.5 px-3 font-semibold">备注说明</th>
                <th className="py-2.5 px-3 font-semibold w-16 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {substitutes.map((rule, idx) => (
                <tr key={`${rule.fromMaterial}-${rule.toMaterial}-${idx}`}>
                  <td className="py-2.5 px-3">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => handleToggleRule(idx)}
                      aria-label={`启用替代规则 ${rule.fromMaterial} 到 ${rule.toMaterial}`}
                      className="w-4 h-4 accent-[var(--accent)]"
                    />
                  </td>
                  <td className="py-2.5 px-3 font-code font-medium text-[var(--text-primary)]">
                    {rule.fromMaterial}
                  </td>
                  <td className="py-2.5 px-3 font-code font-medium text-[var(--accent)]">
                    {rule.toMaterial}
                  </td>
                  <td className="py-2.5 px-3 text-[var(--text-secondary)]">
                    {rule.note}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(idx)}
                      aria-label={`删除规则 ${rule.fromMaterial}`}
                      className="inline-flex items-center justify-center p-1.5 text-[var(--text-muted)] hover:text-[var(--status-only-a)] bg-transparent border-0 cursor-pointer rounded"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <form
            onSubmit={handleAddRule}
            className="flex flex-wrap items-center gap-2 p-3 bg-[#f8fafc] border-t border-[var(--border-subtle)]"
          >
            <input
              type="text"
              value={fromCode}
              onChange={(e) => setFromCode(e.target.value)}
              placeholder="原物料号 (如 170918)"
              aria-label="原物料号"
              className="px-2.5 py-1.5 text-[14px] font-code bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded w-44"
            />
            <input
              type="text"
              value={toCode}
              onChange={(e) => setToCode(e.target.value)}
              placeholder="替代物料号 (如 851079158)"
              aria-label="替代物料号"
              className="px-2.5 py-1.5 text-[14px] font-code bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded w-48"
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="说明 (如 0.75mm² 蓝色导线替代)"
              aria-label="替代说明"
              className="px-2.5 py-1.5 text-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded flex-1 min-w-[180px]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[14px] font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-0 rounded cursor-pointer transition-colors duration-150"
            >
              <Plus size={15} aria-hidden="true" />
              <span>添加规则</span>
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
