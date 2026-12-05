import { useEffect, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import type { DiffOccurrence, DiffRow } from '../../shared/types';
import { getL2GroupInfo } from '../../shared/l2Catalog';

interface TraceDrawerProps {
  row: DiffRow | null;
  orderLabelA: string;
  orderLabelB: string;
  onClose: () => void;
}

function formatQty(val: number): string {
  if (Math.abs(val) < 1e-9) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, '');
}

function OccurrenceList({
  title,
  occurrences,
  totalQty,
  uom,
}: {
  title: string;
  occurrences: DiffOccurrence[];
  totalQty: number;
  uom: string;
}) {
  return (
    <section className="border-t border-[var(--border-subtle)] pt-4">
      <div className="flex items-baseline justify-between gap-2 mb-3">
        <h3 className="text-[14px] font-semibold text-[var(--text-primary)] m-0">
          {title}
        </h3>
        <div className="text-[13px] tabular-nums text-[var(--text-secondary)]">
          合计 <strong className="text-[var(--text-primary)]">{formatQty(totalQty)}</strong> {uom} ({occurrences.length} 行)
        </div>
      </div>

      {occurrences.length === 0 ? (
        <p className="text-[14px] text-[var(--text-muted)] py-3 px-3 bg-[var(--bg-canvas)] rounded">
          该 BOM 中未出现此物料。
        </p>
      ) : (
        <ul className="list-none m-0 p-0 divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded">
          {occurrences.map((occ, idx) => {
            const grpInfo = getL2GroupInfo(occ.l2Group);
            return (
              <li key={`${occ.rowIndex}-${idx}`} className="p-3 bg-[var(--bg-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 font-code text-[13px]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Row {occ.rowIndex}
                    </span>
                    <span className="text-[var(--text-muted)]">L{occ.level}</span>
                    <span className="text-[var(--accent)] font-medium">
                      {occ.l2Group} ({grpInfo.location})
                    </span>
                  </div>
                  <div className="tabular-nums text-[14px] font-semibold text-[var(--text-primary)]">
                    {formatQty(occ.qty)} {occ.uom}
                  </div>
                </div>
                <div className="text-[13px] text-[var(--text-secondary)] font-code break-all">
                  路径: {occ.ancestorPath.join(' > ')} &gt; {occ.originalComponent}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function TraceDrawer({
  row,
  orderLabelA,
  orderLabelB,
  onClose,
}: TraceDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (row) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [row]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };

    // Light-dismiss fallback when closedby="any" is unsupported (Safari)
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener('close', handleClose);
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, [onClose]);

  const handleCopyCode = async () => {
    if (!row) return;
    try {
      await navigator.clipboard.writeText(row.component);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="trace-dialog"
      aria-labelledby="trace-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {row && (
        <div className="flex flex-col h-full">
          <header className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--border-subtle)] bg-[#f8fafc]">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2
                  id="trace-dialog-title"
                  className="font-code text-[19px] font-semibold text-[var(--text-primary)] m-0"
                >
                  {row.component}
                </h2>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded cursor-pointer transition-colors duration-150"
                >
                  {copied ? (
                    <>
                      <Check size={13} aria-hidden="true" />
                      <span>已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} aria-hidden="true" />
                      <span>复制物料号</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
                {row.description || '(无描述)'}
              </p>
            </div>

            <form method="dialog">
              <button
                type="submit"
                autoFocus
                aria-label="关闭溯源面板"
                className="inline-flex items-center justify-center w-8 h-8 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-recessed)] border-0 bg-transparent cursor-pointer transition-colors duration-150"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </form>
          </header>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            <dl className="grid grid-cols-3 gap-3 m-0 p-3 bg-[var(--bg-canvas)] rounded border border-[var(--border-subtle)]">
              <div>
                <dt className="text-[13px] text-[var(--text-muted)]">{orderLabelA}</dt>
                <dd className="m-0 mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatQty(row.qtyA)} {row.uom}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-[var(--text-muted)]">{orderLabelB}</dt>
                <dd className="m-0 mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatQty(row.qtyB)} {row.uom}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-[var(--text-muted)]">数量差值 (B - A)</dt>
                <dd className="m-0 mt-0.5 text-[16px] font-semibold tabular-nums text-[var(--accent)]">
                  {row.delta > 1e-6 ? `+${formatQty(row.delta)}` : formatQty(row.delta)} {row.uom}
                </dd>
              </div>
            </dl>

            {row.substituteApplied && (
              <div className="p-3 rounded border border-[var(--status-qty-border)] bg-[var(--status-qty-bg)] text-[14px] text-[var(--status-qty)]">
                已应用 1:1 替代料规则: <span className="font-code">{row.substituteApplied}</span>
              </div>
            )}

            <OccurrenceList
              title={`BOM A (${orderLabelA}) 出现明细与 S 号路径`}
              occurrences={row.occurrencesA}
              totalQty={row.qtyA}
              uom={row.uom}
            />

            <OccurrenceList
              title={`BOM B (${orderLabelB}) 出现明细与 S 号路径`}
              occurrences={row.occurrencesB}
              totalQty={row.qtyB}
              uom={row.uom}
            />
          </div>
        </div>
      )}
    </dialog>
  );
}
