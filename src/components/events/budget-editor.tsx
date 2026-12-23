"use client";

import { useState } from "react";
import { Lock, Plus, RotateCcw, Trash2, Wallet } from "lucide-react";

import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import type { ActionResult } from "@/lib/actions/types";
import { DEFAULT_CATEGORIES } from "@/lib/constants";
import { allocatePaise, formatINR, paiseToRupeeString, parseRupeesToPaise } from "@/lib/money";
import { pluralize } from "@/lib/utils";

type Row = {
  key: string;
  name: string;
  allocated: string;
  planned: string;
  notes: string;
  approvedPaise: number;
  expenseCount: number;
};

export function BudgetEditor({
  eventId,
  totalBudgetPaise,
  action,
  categories,
  canEdit,
}: {
  eventId: string;
  totalBudgetPaise: number;
  action: (formData: FormData) => Promise<ActionResult>;
  categories: Array<{
    id: string;
    name: string;
    allocatedPaise: number;
    plannedPaise: number;
    notes?: string | null;
    approvedPaise: number;
    expenseCount: number;
  }>;
  canEdit: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(
    categories.map((category) => ({
      key: category.id,
      name: category.name,
      allocated: paiseToRupeeString(category.allocatedPaise),
      planned: paiseToRupeeString(category.plannedPaise),
      notes: category.notes ?? "",
      approvedPaise: category.approvedPaise,
      expenseCount: category.expenseCount,
    })),
  );

  const parse = (value: string) => {
    try {
      return parseRupeesToPaise(value);
    } catch {
      return 0;
    }
  };

  const allocatedTotal = rows.reduce((sum, row) => sum + parse(row.allocated), 0);
  const unallocated = totalBudgetPaise - allocatedTotal;
  const allocationPercent = totalBudgetPaise === 0 ? 0 : (allocatedTotal / totalBudgetPaise) * 100;

  function updateRow(key: string, patch: Partial<Row>) {
    setRows((previous) => previous.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function addRow() {
    setRows((previous) => [
      ...previous,
      {
        key: `new-${Date.now()}`,
        name: "",
        allocated: "0",
        planned: "0",
        notes: "",
        approvedPaise: 0,
        expenseCount: 0,
      },
    ]);
  }

  function resetToDefaults() {
    const amounts = allocatePaise(
      totalBudgetPaise,
      DEFAULT_CATEGORIES.map((category) => category.share),
    );
    setRows(
      DEFAULT_CATEGORIES.map((category, index) => ({
        key: `default-${category.name}-${Date.now()}-${index}`,
        name: category.name,
        allocated: paiseToRupeeString(amounts[index]),
        planned: paiseToRupeeString(amounts[index]),
        notes: "",
        approvedPaise: 0,
        expenseCount: 0,
      })),
    );
  }

  if (!canEdit) {
    return (
      <div className="space-y-3">
        {rows.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            No budget categories have been allocated yet.
          </p>
        ) : (
          rows.map((row) => {
            const allocated = parse(row.allocated);
            const percent = allocated === 0 ? 0 : (row.approvedPaise / allocated) * 100;
            return (
              <div key={row.key} className="rounded-lg border p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold">{row.name}</p>
                  <p className="text-[12px] tabular-nums text-muted-foreground">
                    {formatINR(row.approvedPaise)} approved of {formatINR(allocated)}
                  </p>
                </div>
                <Progress
                  value={Math.min(100, percent)}
                  className="mt-2"
                  indicatorClassName={percent > 100 ? "bg-red-500" : percent >= 85 ? "bg-amber-500" : "bg-emerald-500"}
                />
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{percent.toFixed(0)}% utilised</span>
                  <span>{pluralize(row.expenseCount, "claim")}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    );
  }

  return (
    <ActionForm action={action} submitLabel="Save budget allocations" pendingLabel="Saving budget…" className="space-y-4">
      <input type="hidden" name="eventId" value={eventId} />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3.5 py-2.5 text-[12.5px]">
        <span className="flex items-center gap-1.5 font-medium">
          <Wallet className="h-3.5 w-3.5 text-primary" /> Total event budget {formatINR(totalBudgetPaise)}
        </span>
        <span className={unallocated < 0 ? "font-medium text-red-600" : "text-muted-foreground"}>
          {unallocated < 0
            ? `${formatINR(Math.abs(unallocated))} over the event budget`
            : `${formatINR(unallocated)} unallocated`}
        </span>
      </div>
      <Progress
        value={Math.min(100, allocationPercent)}
        indicatorClassName={unallocated < 0 ? "bg-red-500" : "bg-primary"}
      />

      <div className="space-y-3">
        {rows.map((row, index) => {
          const allocated = parse(row.allocated);
          const exceedsApproved = allocated < row.approvedPaise;
          return (
            <div key={row.key} className="rounded-xl border bg-white p-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.4fr_1fr_1fr_auto]">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground" htmlFor={`categoryName-${index}`}>
                    Category
                  </label>
                  <Input
                    id={`categoryName-${index}`}
                    name="categoryName"
                    value={row.name}
                    onChange={(event) => updateRow(row.key, { name: event.target.value })}
                    placeholder="e.g. Food & Hospitality"
                    required
                    maxLength={60}
                    disabled={row.expenseCount > 0}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground" htmlFor={`categoryAllocated-${index}`}>
                    Allocated (₹)
                  </label>
                  <Input
                    id={`categoryAllocated-${index}`}
                    name="categoryAllocated"
                    value={row.allocated}
                    onChange={(event) => updateRow(row.key, { allocated: event.target.value })}
                    inputMode="decimal"
                    required
                    className={exceedsApproved ? "border-red-300 ring-1 ring-red-100" : undefined}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground" htmlFor={`categoryPlanned-${index}`}>
                    Planned spend (₹)
                  </label>
                  <Input
                    id={`categoryPlanned-${index}`}
                    name="categoryPlanned"
                    value={row.planned}
                    onChange={(event) => updateRow(row.key, { planned: event.target.value })}
                    inputMode="decimal"
                  />
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setRows((previous) => previous.filter((item) => item.key !== row.key))}
                    disabled={row.expenseCount > 0}
                    title={row.expenseCount > 0 ? "Category has expenses and cannot be removed" : "Remove category"}
                  >
                    {row.expenseCount > 0 ? <Lock className="h-4 w-4 text-muted-foreground" /> : <Trash2 className="h-4 w-4 text-muted-foreground" />}
                  </Button>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <Input
                  name="categoryNotes"
                  value={row.notes}
                  onChange={(event) => updateRow(row.key, { notes: event.target.value })}
                  placeholder="Optional note for reviewers (e.g. vendor contract reference)"
                  className="h-8 flex-1 text-[12px]"
                  maxLength={300}
                />
                <span className="text-[11px] text-muted-foreground">
                  {formatINR(row.approvedPaise)} approved · {pluralize(row.expenseCount, "claim")}
                </span>
              </div>
              {exceedsApproved ? (
                <p className="mt-2 text-[11px] font-medium text-red-600">
                  Allocation is below the {formatINR(row.approvedPaise)} already approved for this category.
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={addRow}>
          <Plus className="h-3.5 w-3.5" /> Add category
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={resetToDefaults}>
          <RotateCcw className="h-3.5 w-3.5" /> Reset to default template
        </Button>
      </div>
    </ActionForm>
  );
}
