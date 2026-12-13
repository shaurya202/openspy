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
        className="openspy-drawer-in openspy-modal flex h-full w-full max-w-sm flex-col border-l border-[#2c2f36] p-5 touch-pan-y"
      >
        <div className="flex items-center justify-between pb-3.5 border-b border-[#2c2f36]">
          <div>
            <h2 className="text-xs font-semibold text-[#f2ede0] font-mono uppercase tracking-[0.16em]">
              ARRIVAL LOG
            </h2>
            <p className="text-[11px] text-[#9a9486]">
              Saved locally in your browser
            </p>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-[11px] font-mono text-[#e0563c] hover:text-[#f2ede0] cursor-pointer"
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
                  className="rounded-[2px] border border-[#e0563c]/55 bg-[#e0563c]/15 px-2 py-0.5 text-[11px] font-mono text-[#e0563c] hover:bg-[#e0563c]/25 cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-[11px] font-mono text-[#9a9486] hover:text-[#f2ede0] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close history"
              className="openspy-flap rounded-[2px] p-1.5 text-[#9a9486] hover:text-[#f2ede0] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-4 flex-1 space-y-2 overflow-y-auto openspy-scroll pr-1">
          {items.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-center text-xs text-[#9a9486]">
              <Clock className="h-6 w-6 mb-2 text-[#5c5950]" />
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
                className="openspy-flap group flex gap-3 rounded-[2px] p-2.5 transition hover:border-[#f5b82e]/55"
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
                    className="h-14 w-14 shrink-0 rounded-[2px] object-cover border border-[#2c2f36]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="h-3 w-3 shrink-0 text-[#f5b82e]" />
                      <span className="truncate text-[11px] font-mono uppercase tracking-wider text-[#f2ede0]">
                        {item.result.spot_name}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-[#9a9486] mt-0.5">
                      {[item.result.city, item.result.country]
                        .filter(Boolean)
                        .join(", ") || item.result.confidence_tier}
                    </p>
                    <p className="text-[10px] font-mono text-[#f5b82e]/85 mt-1">
                      {formatCoordinates(item.result.lat, item.result.lng)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  aria-label={`Delete ${item.result.spot_name}`}
                  className="openspy-press self-start flex h-8 w-8 items-center justify-center rounded-[2px] text-[#9a9486] hover:bg-[#0a0b0d] hover:text-[#e0563c] cursor-pointer"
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
