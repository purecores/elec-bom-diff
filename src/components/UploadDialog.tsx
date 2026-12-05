import { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, RotateCcw, Upload, X } from 'lucide-react';
import type { RawBomDataset, VcChecklistData } from '../../shared/types';
import {
  parseSapBomWorkbook,
  parseVcChecklistWorkbook,
} from '../utils/excelParser';

interface UploadDialogProps {
  open: boolean;
  metaALabel: string;
  metaBLabel: string;
  vcLabel: string;
  onClose: () => void;
  onLoadBomA: (dataset: RawBomDataset) => void;
  onLoadBomB: (dataset: RawBomDataset) => void;
  onLoadVc: (vc: VcChecklistData) => void;
  onResetSamples: () => void;
}

export function UploadDialog({
  open,
  metaALabel,
  metaBLabel,
  vcLabel,
  onClose,
  onLoadBomA,
  onLoadBomB,
  onLoadVc,
  onResetSamples,
}: UploadDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draggingSlot, setDraggingSlot] = useState<'a' | 'b' | 'vc' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setErrorMsg(null);
      setStatusMsg(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  const handleFile = async (slot: 'a' | 'b' | 'vc', file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      if (slot === 'a') {
        const parsed = parseSapBomWorkbook(buffer, file.name);
        onLoadBomA(parsed);
        setStatusMsg(`已加载 BOM A: ${file.name} (${parsed.rows.length} 行)`);
      } else if (slot === 'b') {
        const parsed = parseSapBomWorkbook(buffer, file.name);
        onLoadBomB(parsed);
        setStatusMsg(`已加载 BOM B: ${file.name} (${parsed.rows.length} 行)`);
      } else {
        const vc = parseVcChecklistWorkbook(buffer, file.name);
        onLoadVc(vc);
        setStatusMsg(`已加载 VC 清单: ${file.name} (${vc.items.length} 条 S 号)`);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? `解析 ${file.name} 失败: ${err.message}` : 'Excel 解析失败'
      );
    }
  };

  const renderSlot = (
    slot: 'a' | 'b' | 'vc',
    title: string,
    hint: string,
    currentLabel: string
  ) => (
    <label
      className="upload-slot"
      data-dragging={draggingSlot === slot}
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingSlot(slot);
      }}
      onDragLeave={() => setDraggingSlot(null)}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingSlot(null);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleFile(slot, file);
      }}
    >
      <div className="flex items-start gap-3 min-w-0">
        <FileSpreadsheet
          size={18}
          aria-hidden="true"
          className="text-[var(--accent)] mt-0.5 shrink-0"
        />
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-[var(--text-primary)]">
            {title}
          </div>
          <div className="text-[13px] text-[var(--text-muted)]">{hint}</div>
          <div className="text-[13px] font-code text-[var(--accent)] truncate mt-0.5">
            当前: {currentLabel}
          </div>
        </div>
      </div>
      <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[13px] font-medium text-[var(--text-primary)] bg-[var(--bg-recessed)] rounded shrink-0">
        <Upload size={13} aria-hidden="true" />
        选择文件
      </span>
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

  return (
    <dialog
      ref={dialogRef}
      className="center-dialog"
      aria-labelledby="upload-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="flex flex-col">
        <header className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[var(--border-subtle)] bg-[#f8fafc]">
          <h2
            id="upload-dialog-title"
            className="text-[18px] font-semibold text-[var(--text-primary)] m-0"
          >
            导入 SAP BOM 与 VC 选配清单 (.xlsx)
          </h2>
          <form method="dialog">
            <button
              type="submit"
              autoFocus
              aria-label="关闭导入窗口"
              className="inline-flex items-center justify-center w-8 h-8 rounded text-[var(--text-secondary)] hover:bg-[var(--bg-recessed)] border-0 bg-transparent cursor-pointer"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </form>
        </header>

        <div className="p-5 space-y-3">
          <p className="text-[14px] text-[var(--text-secondary)] m-0">
            所有 Excel 文件均在浏览器本地解析（支持 SAP CS12 导出的多层 BOM 及带自动筛选的 VC 清单），不会上传敏感项目图纸。
          </p>

          {renderSlot(
            'a',
            'BOM A (基准 BOM，如 VC 选配方式)',
            '读取 B1 订单/Item、B3 机型描述、第 9 行表头、A 列层级、B 列物料号、F 列数量',
            metaALabel
          )}
          {renderSlot(
            'b',
            'BOM B (对照 BOM，如 EPLAN P8 导入方式)',
            '自动识别层级结构与 2 层级电气组 (E*/I* 开头)',
            metaBLabel
          )}
          {renderSlot(
            'vc',
            'VC 选配清单 (可选，如 RS-X-Beckhoff)',
            '保留 Excel 筛选隐藏状态，自动提取 3 层级 S 号及底部 1:1 替换物料',
            vcLabel
          )}

          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded border border-[var(--status-only-a-border)] bg-[var(--status-only-a-bg)] text-[14px] text-[var(--status-only-a)]"
            >
              {errorMsg}
            </div>
          )}

          {statusMsg && (
            <div
              role="status"
              className="p-3 rounded border border-[var(--status-only-b-border)] bg-[var(--status-only-b-bg)] text-[14px] text-[var(--status-only-b)]"
            >
              {statusMsg}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[#f8fafc]">
          <button
            type="button"
            onClick={() => {
              onResetSamples();
              setStatusMsg('已恢复默认示例: 20557599 (VC) vs 20577407 (EPLAN P8)');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[14px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-transparent border border-[var(--border-strong)] rounded cursor-pointer"
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>恢复 RS-I C4 示例数据</span>
          </button>

          <form method="dialog">
            <button
              type="submit"
              className="px-4 py-1.5 text-[14px] font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] border-0 rounded cursor-pointer"
            >
              完成并查看对比
            </button>
          </form>
        </footer>
      </div>
    </dialog>
  );
}
