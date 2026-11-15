"use client";

import { useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const PAGE_SIZES = [10, 15, 50];
const pageButton = "nx-workspace-button min-h-9 min-w-9 rounded-lg px-2 text-xs tabular-nums";

export function ListPagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  label = "Pagination",
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  label?: string;
}) {
  const [jump, setJump] = useState("");
  const last = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), last);
  const pages = last <= 6
    ? Array.from({ length: last }, (_, index) => index + 1)
    : [...new Set([1, 2, 3, current - 1, current, current + 1, last])]
      .filter((value) => value >= 1 && value <= last)
      .sort((first, second) => first - second);
  const jumpPage = Number(jump);
  const canJump = /^\d+$/.test(jump) && jumpPage >= 1 && jumpPage <= last;

  function choosePage(next: number) {
    setJump("");
    onPageChange(next);
  }

  function submitJump(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canJump) choosePage(jumpPage);
  }

  return (
    <nav aria-label={label} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-[var(--nx-border)] px-3 py-3 sm:px-4">
      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--nx-muted)]">
        <label className="flex items-center gap-2">
          Rows per page
          <select value={pageSize} onChange={(event) => {
            setJump("");
            onPageSizeChange(Number(event.target.value));
          }} className="nx-workspace-field nx-workspace-select h-9 min-h-9 w-20 py-0">
            {PAGE_SIZES.map((size) => <option value={size} key={size}>{size}</option>)}
          </select>
        </label>
        <span className="tabular-nums" aria-live="polite">
          {total ? (current - 1) * pageSize + 1 : 0}–{Math.min(current * pageSize, total)} of {total}
        </span>
      </div>
      {last > 1 && <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" disabled={current === 1} onClick={() => choosePage(current - 1)} aria-label="Previous page" className={pageButton}>
            <ChevronLeft size={16} aria-hidden="true" className="rtl:rotate-180" />
          </button>
          {pages.map((value, index) => (
            <span key={value} className="flex items-center gap-1">
              {index > 0 && value - pages[index - 1] > 1 && <span aria-hidden="true" className="px-1 text-xs text-[var(--nx-muted)]">…</span>}
              <button type="button" aria-label={`Page ${value}`} aria-current={current === value ? "page" : undefined} onClick={() => choosePage(value)}
                className={`${pageButton} aria-[current=page]:border-[var(--nx-control-selected-border)] aria-[current=page]:bg-[var(--nx-control-selected)] aria-[current=page]:text-[var(--ag-green-strong)]`}>
                {value}
              </button>
            </span>
          ))}
          <button type="button" disabled={current === last} onClick={() => choosePage(current + 1)} aria-label="Next page" className={pageButton}>
            <ChevronRight size={16} aria-hidden="true" className="rtl:rotate-180" />
          </button>
        </div>
        <form onSubmit={submitJump} className="flex items-center gap-1">
          <input aria-label="Go to page" inputMode="numeric" autoComplete="off" placeholder="Page" value={jump} onChange={(event) => setJump(event.target.value)}
            className="nx-workspace-field h-9 min-h-9 w-16 px-2 text-xs tabular-nums" />
          <button type="submit" className={pageButton} disabled={!canJump}>Go</button>
        </form>
      </div>}
    </nav>
  );
}
