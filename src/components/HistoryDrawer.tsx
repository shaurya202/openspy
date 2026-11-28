"use client";

import { Clock, MapPin, Trash2, X } from "lucide-react";
import type { ScanHistoryItem } from "@/types/openspy";
import { formatCoordinates } from "@/lib/geo-utils";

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
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-[2px]">
      <div className="flex h-full w-full max-w-sm flex-col border-l border-slate-700/50 bg-[#090d14]/96 p-5 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-100 font-mono tracking-wider">
              RECON HISTORY
            </h2>
            <p className="text-[11px] text-slate-400">
              Stored locally in your browser (IndexedDB)
            </p>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="text-[11px] font-mono text-rose-300 hover:text-rose-200 cursor-pointer"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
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
                    <p className="text-[10px] font-mono text-cyan-300/80 mt-1">
                      {formatCoordinates(item.result.lat, item.result.lng)}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  className="self-start rounded p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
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
