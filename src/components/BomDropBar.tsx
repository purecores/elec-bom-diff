import { useState } from 'react';
import {
  ArrowLeftRight,
  FileSpreadsheet,
  ListChecks,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type {
  BomSourceStyle,
  ParsedBom,
  RawBomDataset,
  VcChecklistData,
} from '../../shared/types';
import {
  parseSapBomWorkbook,
  parseVcChecklistWorkbook,
} from '../utils/excelParser';

interface BomDropBarProps {
  bomA: ParsedBom;
  bomB: ParsedBom;
  vcList: VcChecklistData | null;
  isUsingSample: boolean;
  onLoadBomA: (dataset: RawBomDataset) => void;
  onLoadBomB: (dataset: RawBomDataset) => void;
  onLoadVc: (vc: VcChecklistData) => void;
  onSwapBoms: () => void;
  onResetSamples: () => void;
}

function styleLabel(style: BomSourceStyle): string {
  if (style === 'vc-hierarchy') return 'VC 层级 S 号';
  if (style === 'eplan-flat') return 'EPLAN 导入';
  return '混合层级';
}

export function BomDropBar({
  bomA,
  bomB,
  vcList,
  isUsingSample,
  onLoadBomA,
  onLoadBomB,
  onLoadVc,
  onSwapBoms,
  onResetSamples,
}: BomDropBarProps) {
  const [dragging, setDragging] = useState<'a' | 'b' | 'vc' | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const handleFile = async (slot: 'a' | 'b' | 'vc', file: File) => {
    setFeedback(null);
    try {
      const buffer = await file.arrayBuffer();
      if (slot === 'a') {
        const parsed = parseSapBomWorkbook(buffer, file.name);
        onLoadBomA(parsed);
        setFeedback({
          type: 'ok',
          text: `已载入左表 BOM A: ${file.name} (${parsed.rows.length} 行)`,
        });
      } else if (slot === 'b') {
        const parsed = parseSapBomWorkbook(buffer, file.name);
        onLoadBomB(parsed);
        setFeedback({
          type: 'ok',
          text: `已载入右表 BOM B: ${file.name} (${parsed.rows.length} 行)`,
        });
      } else {
        const vc = parseVcChecklistWorkbook(buffer, file.name);
        onLoadVc(vc);
        setFeedback({
          type: 'ok',
          text: `已载入 VC 清单: ${file.name} (${vc.items.length} 条 S 号)`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? `解析 ${file.name} 失败: ${err.message}`
            : `解析 ${file.name} 失败`,
      });
    }
  };

  const renderDropCard = (slot: 'a' | 'b', title: string, bom: ParsedBom) => {
    const orderTag = bom.meta.orderNo
      ? `${bom.meta.orderNo} / ${bom.meta.itemNo || '-'}`
      : bom.meta.fileName;

    return (
      <label
        className="bom-dropzone"
        data-dragging={dragging === slot}
        data-side={slot}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(slot);
        }}
        onDragLeave={() => setDragging(null)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(null);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleFile(slot, file);
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <FileSpreadsheet
              size={18}
              aria-hidden="true"
              className={
                slot === 'a'
                  ? 'text-[var(--accent)] mt-0.5 shrink-0'
                  : 'text-[#0f766e] mt-0.5 shrink-0'
              }
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                  {title}
                </span>
                <span className="font-code text-[13px] font-medium text-[var(--accent)]">
                  {orderTag}
                </span>
              </div>
              <div className="text-[13px] text-[var(--text-secondary)] truncate mt-0.5">
                {bom.meta.fileName}
                {bom.meta.machineDesc ? ` · ${bom.meta.machineDesc}` : ''}
              </div>
              <div className="text-[13px] text-[var(--text-muted)] tabular-nums mt-0.5">
                {styleLabel(bom.sourceStyle)} · 共 {bom.rows.length} 行 (电气 {bom.electricalRowCount} / 机械 {bom.mechanicalRowCount})
              </div>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[13px] font-medium text-[var(--text-primary)] bg-[var(--bg-recessed)] rounded shrink-0">
            <Upload size={13} aria-hidden="true" />
            <span>拖放/选择</span>
          </span>
        </div>

        <input
          type="file"
          accept=".xlsx,.xls"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(slot, file);
            e.target.value = '';
          }}
        />
      </label>
    );
  };

  return (
    <section
      aria-label="选择或拖放待对比的 Excel BOM 文件"
      className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[6px] p-3.5 sm:p-4 space-y-3"
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] items-stretch gap-2.5">
        {renderDropCard('a', 'BOM A (左表 / 基准)', bomA)}

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onSwapBoms}
            title="左右互换 BOM A 与 BOM B"
            aria-label="左右互换 BOM A 与 BOM B"
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 lg:h-full text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-recessed)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[6px] cursor-pointer transition-colors duration-150"
          >
            <ArrowLeftRight size={15} aria-hidden="true" />
            <span className="lg:hidden">互换左右表</span>
          </button>
        </div>

        {renderDropCard('b', 'BOM B (右表 / 对照)', bomB)}
      </div>

      {/* Compact secondary row for optional VC sheet + sample reset + parse feedback */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[var(--border-subtle)] text-[13px]">
        <div className="flex flex-wrap items-center gap-3">
          <label
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-dashed border-[var(--border-strong)] hover:border-[var(--accent)] hover:bg-[var(--accent-tint)] cursor-pointer transition-colors duration-150"
            data-dragging={dragging === 'vc'}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging('vc');
            }}
            onDragLeave={() => setDragging(null)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(null);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile('vc', file);
            }}
          >
            <ListChecks size={14} aria-hidden="true" className="text-[var(--accent)]" />
            <span className="font-medium text-[var(--text-primary)]">
              VC 选配清单 (可选):
            </span>
            <span className="font-code text-[var(--text-secondary)] max-w-[220px] truncate">
              {vcList ? `${vcList.fileName} [${vcList.sheetName}]` : '点击或拖放 .xlsx'}
            </span>
            <input
              type="file"
              accept=".xlsx,.xls"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile('vc', file);
                e.target.value = '';
              }}
            />
          </label>

          <span className="text-[var(--text-muted)]">
            支持任意 SAP 多层级 BOM 导出 (.xlsx/.xls)，本地浏览器即时解析不上传服务器
          </span>
        </div>

        <div className="flex items-center gap-3">
          {feedback && (
            <span
              role={feedback.type === 'err' ? 'alert' : 'status'}
              className={
                feedback.type === 'err'
                  ? 'text-[var(--status-only-a)] font-medium'
                  : 'text-[var(--status-only-b)] font-medium'
              }
            >
              {feedback.text}
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              onResetSamples();
              setFeedback({
                type: 'ok',
                text: '已载入 RS-I C4 示例 (20557599 vs 20577407)',
              });
            }}
            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline bg-transparent border-0 p-0 cursor-pointer font-medium"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>{isUsingSample ? '重置示例数据' : '载入 RS-I C4 示例'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
