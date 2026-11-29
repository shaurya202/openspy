"use client";

import { useEffect, useRef, useState } from "react";
import { Clock, MapPin, Trash2, X } from "lucide-react";
import type { ScanHistoryItem } from "@/types/openspy";
import { formatCoordinates } from "@/lib/geo-utils";
import { useDialogA11y } from "@/lib/use-dialog-a11y";

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  items: ScanHistoryItem[];
  onSelect: (item: ScanHistoryItem) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

export function HistoryDrawer({
  open,
  onClose,
  items,
  onSelect,
  onDelete,
  onClearAll,
}: HistoryDrawerProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; lastX: number; lastT: number; vx: number } | null>(null);

  useDialogA11y(open, dialogRef, onClose);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      setDragX(0);
      setIsDragging(false);
    }
  }, [open]);

  if (!open) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a, input")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    dragStartRef.current = { x: e.clientX, lastX: e.clientX, lastT: now, vx: 0 };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStartRef.current;
    if (!state) return;
    const now = performance.now();
    const dt = Math.max(1, now - state.lastT);
    state.vx = ((e.clientX - state.lastX) / dt) * 1000;
    state.lastX = e.clientX;
    state.lastT = now;

    const dx = e.clientX - state.x;
    // Rubber-band slightly if dragged left past the edge; 1:1 when dragging right to dismiss
    setDragX(dx < 0 ? dx * 0.15 : dx);
  };

  const handlePointerUp = () => {
    const state = dragStartRef.current;
    if (!state) return;
    dragStartRef.current = null;
    setIsDragging(false);

    if (dragX > 84 || state.vx > 400) {
      onClose();
    } else {
      setDragX(0);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="openspy-scrim-in fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-[2px]"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Recon History"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          transform: dragX !== 0 ? `translateX(${dragX}px)` : undefined,
          transition: isDragging ? "none" : "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className="openspy-drawer-in openspy-modal flex h-full w-full max-w-sm flex-col border-l border-slate-700/50 p-5 touch-pan-y"
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-100 font-mono tracking-wider">
              RECON HISTORY
            </h2>
            <p className="text-xs text-slate-400">
              Saved locally in your browser
            </p>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-[11px] font-mono text-rose-300 hover:text-rose-200 cursor-pointer"
              >
                Clear
              </button>
            )}
            {items.length > 0 && confirmClear && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClear(false);
                    onClearAll();
                  }}
                  className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-mono text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-[11px] font-mono text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close history"
              className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-4 flex-1 space-y-2.5 overflow-y-auto openspy-scroll pr-1">
          {items.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-center text-xs text-slate-500">
              <Clock className="h-6 w-6 mb-2 text-slate-600" />
              <p>No recon scans saved yet.</p>
              <p className="mt-1">
                Every located spot is cached locally for instant zero-cost
                re-flight.
              </p>
            </div>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className="group flex gap-3 rounded-xl border border-slate-800 bg-[#06090f] p-2.5 transition hover:border-cyan-500/45"
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelect(item);
                    onClose();
                  }}
                  className="flex flex-1 gap-3 text-left cursor-pointer min-w-0"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.thumbnailDataUrl}
                    alt={item.result.spot_name}
                    className="h-16 w-16 shrink-0 rounded-lg object-cover border border-slate-800"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="h-3 w-3 shrink-0 text-cyan-300" />
                      <span className="truncate text-xs font-medium text-slate-100">
                        {item.result.spot_name}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-slate-400 mt-0.5">
                      {[item.result.city, item.result.country]
                        .filter(Boolean)
                        .join(", ") || item.result.confidence_tier}
                    </p>
                    <p className="text-[11px] font-mono text-cyan-300/80 mt-1">
                      {formatCoordinates(item.result.lat, item.result.lng)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  aria-label={`Delete ${item.result.spot_name}`}
                  className="openspy-press self-start flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800/70 hover:text-rose-400 cursor-pointer"
                  title="Delete entry"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
