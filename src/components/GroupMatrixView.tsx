import { ArrowRight } from 'lucide-react';
import type { GroupComparisonSummary } from '../../shared/types';
import { getL2GroupInfo } from '../../shared/l2Catalog';

interface GroupMatrixViewProps {
  groups: GroupComparisonSummary[];
  orderLabelA: string;
  orderLabelB: string;
  onJumpToGroup: (groupCode: string) => void;
}

export function GroupMatrixView({
  groups,
  orderLabelA,
  orderLabelB,
  onJumpToGroup,
}: GroupMatrixViewProps) {
  const maxRows = Math.max(
    1,
    ...groups.map((g) => Math.max(g.leafRowsA, g.leafRowsB))
  );

  return (
    <div className="panel-section space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] m-0">
            电气 2 层级组与 EPLAN Location 分布对照
          </h2>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0 max-w-[65ch]">
            VC 选配方式常将机架辅材放入 I031RS0001、操作箱附件放入 E_0472X/E_0473X；EPLAN P8 插件则按 Location (+0400X / +0451X / +0441X / +0471X) 汇总导入。点击任意组可直接筛选该组物料差异。
          </p>
        </div>
        <div className="flex items-center gap-4 text-[13px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[var(--accent)] inline-block" aria-hidden="true" />
            {orderLabelA} (叶子行数)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-[#0f766e] inline-block" aria-hidden="true" />
            {orderLabelB} (叶子行数)
          </span>
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="group-matrix-caption"
        className="table-region"
      >
        <table className="bom-table">
          <caption id="group-matrix-caption" className="sr-only">
            2 层级电气组对比统计表
          </caption>
          <thead>
            <tr>
              <th scope="col">2 层级组 S 号</th>
              <th scope="col">对应 Location / 职责</th>
              <th scope="col" className="w-[240px]">叶子行规模对比 (A vs B)</th>
              <th scope="col" className="text-right">A 唯一料 / S号</th>
              <th scope="col" className="text-right">B 唯一料 / S号</th>
              <th scope="col" className="text-right">组内一致</th>
              <th scope="col" className="text-right">组内差异</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((grp) => {
              const info = getL2GroupInfo(grp.code, grp.labelZh);
              const pctA = Math.round((grp.leafRowsA / maxRows) * 100);
              const pctB = Math.round((grp.leafRowsB / maxRows) * 100);
              const totalGroupDiff = grp.diffCount + grp.onlyACount + grp.onlyBCount;

              return (
                <tr
                  key={grp.code}
                  className="cursor-pointer"
                  onClick={() => onJumpToGroup(grp.code)}
                >
                  <td>
                    <div className="font-code font-semibold text-[var(--text-primary)]">
                      {grp.code}
                    </div>
                    <div className="text-[13px] text-[var(--text-secondary)]">
                      {info.labelZh}
                    </div>
                  </td>
                  <td>
                    <div className="font-code text-[13px] text-[var(--accent)] font-medium">
                      {info.location}
                    </div>
                    <div className="text-[13px] text-[var(--text-muted)] max-w-[240px]">
                      {info.role}
                    </div>
                  </td>
                  <td>
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-[var(--bg-recessed)] rounded-sm overflow-hidden">
                          <div
                            className="h-full bg-[var(--accent)]"
                            style={{ width: `${pctA}%` }}
                          />
                        </div>
                        <span className="w-9 text-right text-[13px] tabular-nums text-[var(--text-secondary)]">
                          {grp.leafRowsA}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-[var(--bg-recessed)] rounded-sm overflow-hidden">
                          <div
                            className="h-full bg-[#0f766e]"
                            style={{ width: `${pctB}%` }}
                          />
                        </div>
                        <span className="w-9 text-right text-[13px] tabular-nums text-[var(--text-secondary)]">
                          {grp.leafRowsB}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap">
                    <span className="font-medium text-[var(--text-primary)]">
                      {grp.uniqueA}
                    </span>{' '}
                    <span className="text-[13px] text-[var(--text-muted)]">
                      / {grp.sNumbersA} S号
                    </span>
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap">
                    <span className="font-medium text-[var(--text-primary)]">
                      {grp.uniqueB}
                    </span>{' '}
                    <span className="text-[13px] text-[var(--text-muted)]">
                      / {grp.sNumbersB} S号
                    </span>
                  </td>
                  <td className="text-right tabular-nums font-medium text-[var(--status-match)]">
                    {grp.exactMatchCount}
                  </td>
                  <td className="text-right tabular-nums">
                    <span
                      className={
                        totalGroupDiff > 0
                          ? 'font-semibold text-[var(--status-qty)]'
                          : 'text-[var(--text-muted)]'
                      }
                    >
                      {totalGroupDiff}
                    </span>
                    <div className="text-[13px] text-[var(--text-muted)]">
                      仅A:{grp.onlyACount} 仅B:{grp.onlyBCount}
                    </div>
                  </td>
                  <td>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onJumpToGroup(grp.code);
                      }}
                      className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--accent)] hover:underline bg-transparent border-0 cursor-pointer p-1"
                    >
                      <span>查看差异</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
