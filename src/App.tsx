import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  GitCompareArrows,
  Layers,
  ListChecks,
  Network,
  Search,
  Split,
} from 'lucide-react';
import sampleBundleJson from '../shared/sampleData.json';
import {
  buildAlignedHierarchyDiff,
  compareBoms,
  crossCheckVcList,
  parseBomDataset,
  reallocateBomToTemplate,
} from '../shared/bomEngine';
import { getL2GroupInfo } from '../shared/l2Catalog';
import type {
  ComparisonMode,
  ComparisonScope,
  DiffRow,
  DiffStatus,
  MaterialCategory,
  RawBomDataset,
  SampleBundle,
  SubstituteRule,
  VcChecklistData,
} from '../shared/types';
import {
  exportDiffToWorkbook,
  exportReallocatedWorkbook,
} from './utils/excelParser';
import { BomDropBar } from './components/BomDropBar';
import { ReallocatedDiffView } from './components/ReallocatedDiffView';
import { HierarchyDiffView } from './components/HierarchyDiffView';
import { DiffTable } from './components/DiffTable';
import { TraceDrawer } from './components/TraceDrawer';
import { GroupMatrixView } from './components/GroupMatrixView';
import { VcChecklistView } from './components/VcChecklistView';

const initialSamples = sampleBundleJson as SampleBundle;

type WorkspaceTab = 'reallocated' | 'hierarchy' | 'diff' | 'groups' | 'vc';

const TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'reallocated', label: '按 VC 层级重分配对照' },
  { id: 'hierarchy', label: '原表双树对照' },
  { id: 'diff', label: '汇总差异清单' },
  { id: 'groups', label: '2 层级组统计' },
  { id: 'vc', label: 'VC 选配与 1:1 替换' },
];

export default function App() {
  const [rawA, setRawA] = useState<RawBomDataset>(initialSamples.bomA);
  const [rawB, setRawB] = useState<RawBomDataset>(initialSamples.bomB);
  const [vcList, setVcList] = useState<VcChecklistData | null>(initialSamples.vcList);
  const [isUsingSample, setIsUsingSample] = useState(true);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('reallocated');
  const [scope, setScope] = useState<ComparisonScope>('electrical');
  const [mode, setMode] = useState<ComparisonMode>('global-leaf');
  const [allowCrossGroup, setAllowCrossGroup] = useState(true);
  const [templateSideOverride, setTemplateSideOverride] = useState<'A' | 'B' | null>(null);
  const [applySubstitutes, setApplySubstitutes] = useState(false);
  const [substitutes, setSubstitutes] = useState<SubstituteRule[]>(
    initialSamples.vcList.substitutes
  );

  // Summary table filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'diffs' | DiffStatus>('diffs');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MaterialCategory>('all');
  const [selectedGroup, setSelectedGroup] = useState<string>('all');

  // Trace drawer dialog state
  const [selectedRow, setSelectedRow] = useState<DiffRow | null>(null);
  const [workerStatus, setWorkerStatus] = useState<string | null>(null);

  const tabRefs = useRef<Record<WorkspaceTab, HTMLButtonElement | null>>({
    reallocated: null,
    hierarchy: null,
    diff: null,
    groups: null,
    vc: null,
  });

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{ ok?: boolean; runtime?: string }>)
          : null
      )
      .then((data) => {
        if (active && data?.ok) {
          setWorkerStatus('Cloudflare Worker API');
        }
      })
      .catch(() => {
        // Pure client mode still works completely offline
      });
    return () => {
      active = false;
    };
  }, []);

  const parsedA = useMemo(() => parseBomDataset(rawA), [rawA]);
  const parsedB = useMemo(() => parseBomDataset(rawB), [rawB]);

  // Auto-detect VC hierarchy template side unless user explicitly chose one
  const activeTemplateSide: 'A' | 'B' = useMemo(() => {
    if (templateSideOverride) return templateSideOverride;
    if (parsedB.sourceStyle === 'vc-hierarchy' && parsedA.sourceStyle !== 'vc-hierarchy') {
      return 'B';
    }
    return 'A';
  }, [templateSideOverride, parsedA.sourceStyle, parsedB.sourceStyle]);

  const compareOptions = useMemo(
    () => ({
      scope,
      mode,
      applySubstitutes,
      substitutes,
      selectedL2Groups: selectedGroup === 'all' ? [] : [selectedGroup],
    }),
    [scope, mode, applySubstitutes, substitutes, selectedGroup]
  );

  const comparison = useMemo(
    () => compareBoms(parsedA, parsedB, compareOptions),
    [parsedA, parsedB, compareOptions]
  );

  const reallocation = useMemo(() => {
    const templateBom = activeTemplateSide === 'A' ? parsedA : parsedB;
    const sourceBom = activeTemplateSide === 'A' ? parsedB : parsedA;
    return reallocateBomToTemplate(templateBom, sourceBom, activeTemplateSide, {
      scope,
      allowCrossGroup,
      applySubstitutes,
      substitutes,
    });
  }, [
    parsedA,
    parsedB,
    activeTemplateSide,
    scope,
    allowCrossGroup,
    applySubstitutes,
    substitutes,
  ]);

  const hierarchy = useMemo(
    () =>
      buildAlignedHierarchyDiff(parsedA, parsedB, {
        ...compareOptions,
        selectedL2Groups: [],
      }),
    [parsedA, parsedB, compareOptions]
  );

  const vcCheck = useMemo(() => {
    if (!vcList) return null;
    return crossCheckVcList(vcList, parsedA, parsedB);
  }, [vcList, parsedA, parsedB]);

  const availableGroups = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of comparison.groupSummaries) {
      map.set(g.code, `${g.code} (${getL2GroupInfo(g.code, g.labelZh).labelZh})`);
    }
    for (const g of [...parsedA.l2Groups, ...parsedB.l2Groups]) {
      const matchScope =
        scope === 'all' ||
        (scope === 'electrical' && g.isElectrical) ||
        (scope === 'mechanical' && !g.isElectrical);
      if (matchScope && !map.has(g.code)) {
        map.set(g.code, `${g.code} (${g.labelZh})`);
      }
    }
    return Array.from(map.entries());
  }, [comparison.groupSummaries, parsedA.l2Groups, parsedB.l2Groups, scope]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return comparison.rows.filter((row) => {
      if (statusFilter === 'diffs') {
        if (row.status === 'match') return false;
      } else if (statusFilter !== 'all' && row.status !== statusFilter) {
        return false;
      }

      if (categoryFilter !== 'all' && row.category !== categoryFilter) {
        return false;
      }

      if (q) {
        const hitComp = row.component.toLowerCase().includes(q);
        const hitDesc = row.description.toLowerCase().includes(q);
        const hitSize = row.size.toLowerCase().includes(q);
        const hitGroup = row.groupKey.toLowerCase().includes(q);
        const hitPath =
          row.occurrencesA.some((o) =>
            o.ancestorPath.some((p) => p.toLowerCase().includes(q))
          ) ||
          row.occurrencesB.some((o) =>
            o.ancestorPath.some((p) => p.toLowerCase().includes(q))
          );
        if (!hitComp && !hitDesc && !hitSize && !hitGroup && !hitPath) {
          return false;
        }
      }
      return true;
    });
  }, [comparison.rows, searchQuery, statusFilter, categoryFilter]);

  const orderLabelA = parsedA.meta.orderNo
    ? `${parsedA.meta.orderNo}/${parsedA.meta.itemNo || '2001'}`
    : parsedA.meta.fileName;
  const orderLabelB = parsedB.meta.orderNo
    ? `${parsedB.meta.orderNo}/${parsedB.meta.itemNo || '2001'}`
    : parsedB.meta.fileName;

  const downloadBytes = (bytes: Uint8Array, fileName: string) => {
    const blob = new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportXlsx = () => {
    if (activeTab === 'reallocated') {
      handleExportReallocated();
      return;
    }
    downloadBytes(
      exportDiffToWorkbook(comparison),
      `Electrical_BOM_Diff_${parsedA.meta.orderNo || 'A'}_vs_${parsedB.meta.orderNo || 'B'}.xlsx`
    );
  };

  const handleExportReallocated = () => {
    downloadBytes(
      exportReallocatedWorkbook(reallocation),
      `VC_Reallocated_BOM_${reallocation.templateMeta.orderNo || 'Template'}_vs_${reallocation.sourceMeta.orderNo || 'Source'}.xlsx`
    );
  };

  const handleExportCsv = async () => {
    try {
      const res = await fetch('/api/export/csv', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ result: comparison }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Electrical_BOM_Diff_${parsedA.meta.orderNo || 'A'}_vs_${parsedB.meta.orderNo || 'B'}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
    } catch {
      // Fallback to client CSV generation below
    }
    const headers = ['Status', 'Category', 'Component', 'Description', 'UoM', 'QtyA', 'QtyB', 'Delta'];
    const lines = [
      headers.join(','),
      ...comparison.rows.map((r) =>
        [
          r.status,
          r.category,
          r.component,
          `"${r.description.replace(/"/g, '""')}"`,
          r.uom,
          r.qtyA,
          r.qtyB,
          r.delta,
        ].join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Electrical_BOM_Diff_${parsedA.meta.orderNo || 'A'}_vs_${parsedB.meta.orderNo || 'B'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;
    else return;

    e.preventDefault();
    const nextTab = TABS[nextIdx].id;
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const handleJumpToGroup = (groupCode: string) => {
    setSelectedGroup(groupCode);
    setStatusFilter('all');
    setActiveTab('diff');
  };

  const handleFocusCoreDiffs = () => {
    setActiveTab('diff');
    setCategoryFilter('core');
    setStatusFilter('diffs');
    setSelectedGroup('all');
  };

  const handleSwapBoms = () => {
    setRawA(rawB);
    setRawB(rawA);
    setTemplateSideOverride(null);
    setSelectedRow(null);
  };

  const handleResetSamples = () => {
    setRawA(initialSamples.bomA);
    setRawB(initialSamples.bomB);
    setVcList(initialSamples.vcList);
    setSubstitutes(initialSamples.vcList.substitutes);
    setIsUsingSample(true);
    setTemplateSideOverride(null);
    setSelectedGroup('all');
    setCategoryFilter('all');
    setStatusFilter('diffs');
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Compact single-line masthead */}
      <header className="sticky top-0 z-10 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]">
        <div className="max-w-[1520px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="24" height="24" rx="5" fill="#0B4F9C" />
              <path
                d="M5.5 7.5h13M5.5 12h9M5.5 16.5h11.5"
                stroke="#fff"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <circle cx="17.5" cy="12" r="2" fill="#38BDF8" />
            </svg>
            <h1 className="text-[18px] font-bold tracking-[-0.02em] text-[var(--text-primary)] m-0 truncate">
              ElecBOM Diff Studio
            </h1>
            <span className="hidden md:inline text-[14px] text-[var(--text-muted)] border-l border-[var(--border-subtle)] pl-3 truncate">
              VC 层级重分配 &amp; 电气 BOM 对比工作台
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className="hidden sm:inline text-[13px] font-medium text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
            >
              导出 CSV
            </button>
            <button
              type="button"
              onClick={handleExportXlsx}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[14px] font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-0 rounded-[6px] cursor-pointer transition-colors duration-150"
            >
              <Download size={15} aria-hidden="true" />
              <span className="hidden sm:inline">导出 Excel 报告</span>
              <span className="sm:hidden">导出</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1520px] w-full mx-auto px-4 sm:px-6 py-4 space-y-4">
        {/* Always-visible Excel Drag & Drop Selector */}
        <BomDropBar
          bomA={parsedA}
          bomB={parsedB}
          vcList={vcList}
          isUsingSample={isUsingSample}
          onLoadBomA={(d) => {
            setRawA(d);
            setIsUsingSample(false);
            setTemplateSideOverride(null);
          }}
          onLoadBomB={(d) => {
            setRawB(d);
            setIsUsingSample(false);
            setTemplateSideOverride(null);
          }}
          onLoadVc={(vc) => {
            setVcList(vc);
            if (vc.substitutes.length > 0) {
              setSubstitutes(vc.substitutes);
            }
          }}
          onSwapBoms={handleSwapBoms}
          onResetSamples={handleResetSamples}
        />

        {/* Compact hairline-divided KPI strip */}
        <section
          aria-label="BOM 核销与差异概览"
          className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[6px] overflow-hidden"
        >
          <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)] m-0">
            <div className="px-4 py-2.5">
              <dt className="text-[13px] text-[var(--text-muted)]">VC 基准行核销率</dt>
              <dd className="m-0 mt-0.5 text-[19px] font-semibold tabular-nums text-[var(--status-only-b)]">
                {reallocation.summary.fulfillmentRate.toFixed(1)}%
              </dd>
            </div>
            <div className="px-4 py-2.5">
              <dt className="text-[13px] text-[var(--text-muted)]">同组 / 跨组满额行</dt>
              <dd className="m-0 mt-0.5 text-[19px] font-semibold tabular-nums text-[var(--text-primary)]">
                {reallocation.summary.sameGroupFullCount}{' '}
                <span className="text-[14px] font-normal text-[var(--status-moved)]">
                  / {reallocation.summary.crossGroupFullCount}
                </span>
              </dd>
            </div>
            <div className="px-4 py-2.5">
              <dt className="text-[13px] text-[var(--text-muted)]">基准短缺 / 缺失行</dt>
              <dd className="m-0 mt-0.5 text-[19px] font-semibold tabular-nums text-[var(--status-only-a)]">
                {reallocation.summary.shortageRowCount}
              </dd>
            </div>
            <div className="px-4 py-2.5">
              <dt className="text-[13px] text-[var(--text-muted)]">对侧多出 / 余量项</dt>
              <dd className="m-0 mt-0.5 text-[19px] font-semibold tabular-nums text-[var(--status-only-b)]">
                +{reallocation.summary.surplusItemCount}
              </dd>
            </div>
            <div className="px-4 py-2.5">
              <dt className="text-[13px] text-[var(--text-muted)]">唯一料总数 / 仅A·B</dt>
              <dd className="m-0 mt-0.5 text-[19px] font-semibold tabular-nums text-[var(--text-primary)]">
                {comparison.summary.totalUnique}{' '}
                <span className="text-[13px] font-normal text-[var(--text-muted)]">
                  ({comparison.summary.onlyACount}/{comparison.summary.onlyBCount})
                </span>
              </dd>
            </div>
            <div className="px-4 py-2.5 bg-[#f8fafc]">
              <dt className="text-[13px] text-[var(--text-muted)]">核心器件冲突</dt>
              <dd className="m-0 mt-0.5 flex items-baseline justify-between gap-2">
                <span className="text-[19px] font-semibold tabular-nums text-[var(--status-only-a)]">
                  {comparison.summary.coreDiffCount}
                </span>
                <button
                  type="button"
                  onClick={handleFocusCoreDiffs}
                  className="text-[13px] font-medium text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                >
                  仅看核心
                </button>
              </dd>
            </div>
          </dl>
        </section>

        {/* Accessible workspace tabs (Default: VC Hierarchy Reallocation Diff!) */}
        <div>
          <div
            role="tablist"
            aria-label="BOM 分析视图切换"
            className="workspace-tablist bg-[var(--bg-surface)] px-2 rounded-t-[6px] border-t border-x border-[var(--border-subtle)]"
          >
            {TABS.map((tab, idx) => (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={activeTab === tab.id}
                tabIndex={activeTab === tab.id ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className="workspace-tab"
              >
                {tab.id === 'reallocated' && <Split size={15} aria-hidden="true" />}
                {tab.id === 'hierarchy' && <Network size={15} aria-hidden="true" />}
                {tab.id === 'diff' && <GitCompareArrows size={15} aria-hidden="true" />}
                {tab.id === 'groups' && <Layers size={15} aria-hidden="true" />}
                {tab.id === 'vc' && <ListChecks size={15} aria-hidden="true" />}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="bg-[var(--bg-surface)] border-x border-b border-[var(--border-subtle)] rounded-b-[6px] p-4 sm:p-5">
            {activeTab === 'reallocated' && (
              <div role="tabpanel" aria-labelledby="tab-reallocated">
                <ReallocatedDiffView
                  result={reallocation}
                  diffRows={comparison.rows}
                  orderLabelA={orderLabelA}
                  orderLabelB={orderLabelB}
                  scope={scope}
                  allowCrossGroup={allowCrossGroup}
                  applySubstitutes={applySubstitutes}
                  templateSide={activeTemplateSide}
                  onChangeScope={(nextScope) => {
                    setScope(nextScope);
                    setSelectedGroup('all');
                  }}
                  onToggleCrossGroup={setAllowCrossGroup}
                  onToggleSubstitutes={setApplySubstitutes}
                  onChangeTemplateSide={setTemplateSideOverride}
                  onExportReallocated={handleExportReallocated}
                  onInspectDiffRow={setSelectedRow}
                />
              </div>
            )}

            {activeTab === 'hierarchy' && (
              <div role="tabpanel" aria-labelledby="tab-hierarchy">
                <HierarchyDiffView
                  hierarchy={hierarchy}
                  diffRows={comparison.rows}
                  orderLabelA={orderLabelA}
                  orderLabelB={orderLabelB}
                  mode={mode}
                  scope={scope}
                  applySubstitutes={applySubstitutes}
                  sharedKitCount={comparison.sharedKitSNumbers.length}
                  onChangeMode={setMode}
                  onChangeScope={(nextScope) => {
                    setScope(nextScope);
                    setSelectedGroup('all');
                  }}
                  onToggleSubstitutes={setApplySubstitutes}
                  onInspectDiffRow={setSelectedRow}
                />
              </div>
            )}

            {activeTab === 'diff' && (
              <div
                role="tabpanel"
                aria-labelledby="tab-diff"
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                  <div
                    className="segmented-group"
                    role="radiogroup"
                    aria-label="BOM 展开与汇总算法"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mode === 'global-leaf'}
                      onClick={() => setMode('global-leaf')}
                      className="segmented-option"
                    >
                      全机底层物料汇总
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mode === 'group-leaf'}
                      onClick={() => setMode('group-leaf')}
                      className="segmented-option"
                    >
                      按 2 层级组独立对比
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={mode === 'kit-aware'}
                      onClick={() => setMode('kit-aware')}
                      className="segmented-option"
                    >
                      共享套件 S 号合并 ({comparison.sharedKitSNumbers.length})
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-[14px]">
                    <label className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
                      <span>BOM 范围</span>
                      <select
                        value={scope}
                        onChange={(e) => {
                          setScope(e.target.value as ComparisonScope);
                          setSelectedGroup('all');
                        }}
                        className="px-2.5 py-1.5 text-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[6px] text-[var(--text-primary)]"
                      >
                        <option value="electrical">仅电气物料 (E*/I*)</option>
                        <option value="all">全部物料 (电气+机械)</option>
                        <option value="mechanical">仅机械物料</option>
                      </select>
                    </label>

                    <label className="inline-flex items-center gap-2 px-2.5 py-1.5 text-[13px] text-[var(--text-primary)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[6px] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={applySubstitutes}
                        onChange={(e) => setApplySubstitutes(e.target.checked)}
                        className="w-4 h-4 accent-[var(--accent)]"
                      />
                      <span>应用 1:1 替代规则</span>
                    </label>
                  </div>
                </div>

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
                      placeholder="搜索物料号、描述、父级 S 号..."
                      aria-label="筛选物料"
                      className="w-full pl-9 pr-3 py-1.5 text-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[6px] text-[var(--text-primary)]"
                    />
                  </label>

                  <select
                    aria-label="按差异状态筛选"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as 'all' | 'diffs' | DiffStatus)
                    }
                    className="px-2.5 py-1.5 text-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[6px] text-[var(--text-primary)]"
                  >
                    <option value="diffs">
                      全部差异与跨组 ({comparison.summary.onlyACount + comparison.summary.onlyBCount + comparison.summary.qtyDiffCount + comparison.summary.movedCount})
                    </option>
                    <option value="all">全部物料 ({comparison.summary.totalUnique})</option>
                    <option value="only_a">仅 BOM A ({comparison.summary.onlyACount})</option>
                    <option value="only_b">仅 BOM B ({comparison.summary.onlyBCount})</option>
                    <option value="qty_diff">数量差异 ({comparison.summary.qtyDiffCount})</option>
                    <option value="moved">跨组一致 ({comparison.summary.movedCount})</option>
                    <option value="match">完全一致 ({comparison.summary.matchCount})</option>
                  </select>

                  <select
                    aria-label="按器件类别筛选"
                    value={categoryFilter}
                    onChange={(e) =>
                      setCategoryFilter(e.target.value as 'all' | MaterialCategory)
                    }
                    className="px-2.5 py-1.5 text-[14px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[6px] text-[var(--text-primary)]"
                  >
                    <option value="all">全部分类</option>
                    <option value="core">核心器件 (面板/PLC/开关/继电器)</option>
                    <option value="terminal">端子与接插件</option>
                    <option value="cable">线缆与波纹管</option>
                    <option value="consumable">辅材与标识</option>
                  </select>

                  <select
                    aria-label="按 2 层级组筛选"
                    value={selectedGroup}
                    onChange={(e) => setSelectedGroup(e.target.value)}
                    className="px-2.5 py-1.5 text-[14px] font-code bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[6px] text-[var(--text-primary)] max-w-[240px]"
                  >
                    <option value="all">全部 2 层级组</option>
                    {availableGroups.map(([code, label]) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>

                  <span className="ml-auto text-[13px] tabular-nums text-[var(--text-muted)]">
                    当前显示 {filteredRows.length} / {comparison.rows.length} 条
                  </span>
                </div>

                <DiffTable
                  rows={filteredRows}
                  orderLabelA={orderLabelA}
                  orderLabelB={orderLabelB}
                  onSelectRow={setSelectedRow}
                />
              </div>
            )}

            {activeTab === 'groups' && (
              <div role="tabpanel" aria-labelledby="tab-groups">
                <GroupMatrixView
                  groups={comparison.groupSummaries}
                  orderLabelA={orderLabelA}
                  orderLabelB={orderLabelB}
                  onJumpToGroup={handleJumpToGroup}
                />
              </div>
            )}

            {activeTab === 'vc' && (
              <div role="tabpanel" aria-labelledby="tab-vc">
                <VcChecklistView
                  vcList={vcList}
                  vcCheck={vcCheck}
                  orderLabelA={orderLabelA}
                  orderLabelB={orderLabelB}
                  substitutes={substitutes}
                  applySubstitutes={applySubstitutes}
                  onToggleApplySubstitutes={setApplySubstitutes}
                  onUpdateSubstitutes={setSubstitutes}
                />
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="max-w-[1520px] w-full mx-auto px-4 sm:px-6 py-4 text-[13px] text-[var(--text-muted)] flex flex-wrap items-center justify-between gap-2">
        <span>
          ElecBOM Diff Studio | 按 VC 层级重分配核销与多模式电气 BOM 对比工具
        </span>
        {workerStatus && <span>{workerStatus}</span>}
      </footer>

      <TraceDrawer
        row={selectedRow}
        orderLabelA={orderLabelA}
        orderLabelB={orderLabelB}
        onClose={() => setSelectedRow(null)}
      />
    </div>
  );
}
