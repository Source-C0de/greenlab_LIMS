// =========================================================================
// TestRowExpandable — single parameter row inside the sample test table.
// The parent TestTable flattens every test's parameters into one row each,
// so this component renders the summary columns (Test/Parameter / Status)
// plus the View / Edit / Delete actions.
//
// STATUS IS THE ONLY VALUE ON TOP. Expanding the row reveals the five
// analytical values — Limit, Result, Unit, MU, Reference — and the recent
// review decision history. Nothing is printed in both places: the earlier
// layout showed every parameter twice, once per row and once per panel.
//
// Read-only — approval / rejection actions live in the single
// TestReviewDrawer opened from the sample header's "Review" button.
// =========================================================================

import { useState } from "react";
import {
  TableCell,
  TableRow,
} from "@/shared/ui/table";
import { Checkbox } from "@/shared/ui/checkbox";
import { Button } from "@/shared/ui/button";
import { Badge } from "@/shared/ui/badge";
import { StatusBadge } from "@/presentation/components/shared/StatusBadge";
import { ApprovalChainPanel } from "@/presentation/components/features/approvals/ApprovalChainPanel";
import { useAppContext } from "@/presentation/providers/AppContext";
import {
  currentStage,
  roleForStage,
  type ParameterValue,
} from "@/infrastructure/mock/data/samples";
import { approvalLabels } from "@/presentation/hooks/test-approvals/labels";
import { useTestAnalysts } from "@/presentation/hooks/useTestAnalysts";
import {
  ChevronRight,
  Eye,
  History,
  Edit as EditIcon,
  Trash2,
} from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { formatMachineDateTime } from "@/shared/lib/date-format";
import { testRowLabels } from "@/shared/lib/doubled-name";

// Re-export the Test type so consumers (TestTable) can keep using
// TestTableTest as an alias for the domain Test.
export type TestTableTest = import("@/infrastructure/mock/data/samples").Test;

/**
 * The review statuses in which a parameter result may still be recorded.
 *
 * A test that has reached an approval stage is read-only — the sign-offs
 * are about the result it carries. `changes_requested` stays editable
 * because the approver explicitly asked for the result to be changed.
 */
const EDITABLE_REVIEW_STATUSES = new Set<string>([
  "draft",
  "pending",
  "in_progress",
  "changes_requested",
]);

interface TestRowExpandableProps {
  test: TestTableTest;
  parameter: ParameterValue;
  onView: (id: string) => void;
  /**
   * Edit ONE PARAMETER ROW.
   *
   * The parameter's id travels with the test's id because the edit targets
   * a single row of the test's parameter list — the value and the pass/fail
   * status of that one parameter, not the whole test.
   */
  onEdit?: (testId: string, parameterId: string) => void;
  onDelete?: (testId: string) => void;
  /** Show Edit + Delete buttons only when true. Caller (TestTable) gates
   *  by the current user's role. */
  canModifyTest?: boolean;
}

// Format the Limit column to show "<min> – <max> <unit>". When only one side
// of the range is defined we render a half-open style (≥ min or ≤ max).
function formatLimit(p: ParameterValue): string {
  if (p.min == null && p.max == null) return "—";
  if (p.min != null && p.max != null) {
    const l = Number.isInteger(p.min) ? p.min.toString() : p.min.toFixed(2);
    const r = Number.isInteger(p.max) ? p.max.toString() : p.max.toFixed(2);
    return `${l} – ${r}${p.unit ? ` ${p.unit}` : ""}`;
  }
  if (p.min != null) return `≥ ${p.min}${p.unit ? ` ${p.unit}` : ""}`;
  return `≤ ${p.max}${p.unit ? ` ${p.unit}` : ""}`;
}

function formatResult(p: ParameterValue): string {
  return p.value?.toString().trim() || "—";
}

export function TestRowExpandable({
  test,
  parameter,
  onView,
  onEdit,
  onDelete,
  canModifyTest,
}: TestRowExpandableProps) {
  const { language, currentRole } = useAppContext();
  const isRtl = language === "ar";
  const labels = approvalLabels(isRtl ? "ar" : "en");

  const [expanded, setExpanded] = useState(false);

  /**
   * The two labels this row shows.
   *
   * The API's per-parameter row carries ONE name field, which the SPA uses
   * as both the test name and the parameter name — so a row whose catalogue
   * entry was seeded with the name doubled printed the same text twice.
   * `testRowLabels()` collapses that and returns a `null` parameter when
   * there is genuinely nothing to separate.
   */
  const rowLabels = testRowLabels(test.name, parameter.name);

  // `assignedTo` is a user-ID — resolve it to the analyst's name.
  const { summary: analystSummary } = useTestAnalysts(test);

  const stage = currentStage(test);
  const canActOnStage =
    !!stage &&
    (currentRole === roleForStage(stage) || currentRole === "superadmin");

  /**
   * Whether this parameter row may still be edited.
   *
   * A test that has ENTERED the approval chain is read-only: once it is
   * waiting for a lab supervisor, a technical manager or QA, the result it
   * carries is what those sign-offs are about. Editing it afterwards would
   * silently change the subject of a decision that has already been taken.
   *
   * `changes_requested` is the exception that proves the rule — the
   * approver asked for a change, so the analyst must be able to make it.
   */
  const isEditable =
    canModifyTest &&
    EDITABLE_REVIEW_STATUSES.has(test.reviewStatus);

  /**
   * Why the Edit button is disabled — shown in its tooltip.
   *
   * A disabled button with no stated reason is a dead end: the user cannot
   * tell whether the button is broken, whether they lack the permission, or
   * whether the record is simply locked. Only the LOCK is explained here;
   * a missing permission is not explained, because in that case the button
   * is not rendered at all.
   */
  const lockedReason = isRtl
    ? "هذا الاختبار دخل في سلسلة الاعتماد ولم يعد قابلاً للتعديل."
    : "This test has entered the approval chain and is now read-only.";

  // Row highlight is driven by the *parameter* status (pass / warn / fail),
  // not the test-level review status, so lab staff can spot bad readings fast.
  const parameterRowTone =
    parameter.status === "fail"
      ? "bg-red-500/5 hover:bg-red-500/10"
      : canActOnStage
      ? "bg-amber-500/5 hover:bg-amber-500/10"
      : "";

  return (
    <>
      {/* Summary row */}
      <TableRow
        className={cn(
          "cursor-pointer hover:bg-muted/30 transition-colors",
          parameterRowTone,
        )}
        onClick={() => setExpanded((v) => !v)}
      >
        <TableCell onClick={(e) => e.stopPropagation()}>
          <Checkbox />
        </TableCell>
        <TableCell>
          <div className="flex items-start gap-2">
            <ChevronRight
              className={cn(
                "h-4 w-4 text-muted-foreground transition-transform shrink-0 mt-0.5",
                expanded && (isRtl ? "-rotate-90" : "rotate-90"),
              )}
            />
            <div className="min-w-0">
              {/* The name WRAPS rather than truncating: `truncate` sets
                  `white-space:nowrap`, which `break-words` does not undo,
                  so keeping both would keep the truncation. A long test name
                  must stay fully readable — it is the row's identity. */}
              <div className="flex items-start gap-1.5 flex-wrap">
                <span className="font-medium break-words min-w-0">
                  {rowLabels.test}
                </span>
                {rowLabels.parameter && (
                  <>
                    <span className="text-muted-foreground text-xs">/</span>
                    <span className="font-medium break-words text-primary min-w-0">
                      {rowLabels.parameter}
                    </span>
                  </>
                )}
              </div>
              {/* Compact 3-stage chain lives right under the test name */}
              <div className="mt-1">
                <ApprovalChainPanel
                  approvals={test.approvals}
                  reviewStatus={test.reviewStatus}
                  variant="compact"
                />
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                <Badge variant="outline" className="font-mono text-[10px]">
                  {test.method}
                </Badge>
                <span className="truncate">
                  {/* `Test.assignedTo` is a user-ID, so it is resolved to a
                      name rather than shown raw. */}
                  {analystSummary || "—"}
                </span>
              </div>
            </div>
          </div>
        </TableCell>
        {/* STATUS IS THE ONLY ANALYTICAL VALUE IN THE SUMMARY ROW.
            Limit, Result, Unit, MU and Reference all live in the expanded
            panel below — showing them here too printed every parameter
            twice. The verdict stays on top because it is what the eye
            scans the list for. */}
        <TableCell>
          <StatusBadge status={parameter.status} />
        </TableCell>
        <TableCell className="text-end">
          {/* The buttons are 32px, not the shared `size="icon"` 36px: three
              of them plus gaps did not fit in the action column without
              forcing the table wider than the viewport. */}
          <div className="flex items-center justify-end gap-0.5 p-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={(e) => {
                e.stopPropagation();
                // The single TestDrawer lives in the parent (SampleDetail); we
                // just notify it which test to show. Opening a second drawer
                // here used to render two stacked Sheet overlays (black blobs).
                onView(test.id);
              }}
              title={isRtl ? "عرض" : "View"}
            >
              <Eye className="h-4 w-4" />
            </Button>
            {canModifyTest && onEdit && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(test.id, parameter.id);
                }}
                // The tooltip states WHY the button is disabled when the
                // test is locked. A disabled button with no reason is a
                // dead end.
                title={isEditable ? (isRtl ? "تعديل" : "Edit") : lockedReason}
                disabled={!isEditable}
              >
                <EditIcon className="h-4 w-4" />
              </Button>
            )}
            {canModifyTest && onDelete && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(test.id);
                }}
                title={isRtl ? "حذف" : "Delete"}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        </TableCell>
      </TableRow>

      {/* Expanded panel */}
      {expanded && (
        <TableRow className="bg-muted/10 hover:bg-muted/10">
          {/* The panel spans every column of the summary row above it —
              four of them: select / name / status / actions. */}
          <TableCell colSpan={4} className="p-0">
            <div className="px-6 py-4 space-y-4">
              {/* Parameter detail */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                  {rowLabels.parameter ?? rowLabels.test} — {labels.parametersTitle}
                </h4>
                {/* ALL FIVE ANALYTICAL VALUES LIVE HERE, and nowhere else.
                    The summary row above carries only the Status badge, so
                    this table is the single place a parameter's limit,
                    result, unit, MU and reference are shown. Status is
                    deliberately absent — it is already on top. */}
                <div className="rounded-md border overflow-hidden bg-background">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/30">
                      <tr>
                        <th className="px-3 py-2 text-start font-medium">Limit</th>
                        <th className="px-3 py-2 text-start font-medium">Result</th>
                        <th className="px-3 py-2 text-start font-medium">Unit</th>
                        <th className="px-3 py-2 text-start font-medium">MU</th>
                        <th className="px-3 py-2 text-start font-medium">Reference</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-t">
                        <td className="px-3 py-2 font-mono text-xs">
                          {formatLimit(parameter)}
                        </td>
                        {/* The fail tint TRAVELS with the result: a failing
                            reading must still read as failing once it has
                            moved down here. */}
                        <td
                          className={cn(
                            "px-3 py-2 font-mono",
                            parameter.status === "fail" && "text-red-600",
                          )}
                        >
                          {formatResult(parameter)}
                        </td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">
                          {parameter.unit || "—"}
                        </td>
                        <td className="px-3 py-2 text-xs font-mono text-muted-foreground">
                          {parameter.mu || "—"}
                        </td>
                        <td className="px-3 py-2 text-xs font-mono text-muted-foreground">
                          {parameter.reference || "—"}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {parameter.note && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Note:</span>{" "}
                    {parameter.note}
                  </p>
                )}
              </div>

              {/* History */}
              {test.reviewHistory && test.reviewHistory.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2 flex items-center gap-1">
                    <History className="h-3 w-3" />
                    {labels.historyTitle}
                  </h4>
                  <ol className="space-y-2">
                    {test.reviewHistory.map((h) => {
                      const stageLabel =
                        h.stage === "lab_supervisor"
                          ? labels.stageLabSupervisor
                          : h.stage === "tech_manager"
                          ? labels.stageTechManager
                          : h.stage === "qa"
                          ? labels.stageQa
                          : null;
                      return (
                        <li
                          key={h.id}
                          className="rounded-md border bg-background p-2 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-medium">
                              {h.decision === "approved"
                                ? labels.approvedWord
                                : labels.rejectedWord}
                              {stageLabel && (
                                <span className="text-muted-foreground ms-2">
                                  • {stageLabel}
                                </span>
                              )}
                            </span>
                            <span className="text-muted-foreground">
                              {formatMachineDateTime(h.createdAt)}
                            </span>
                          </div>
                          <div className="text-muted-foreground mt-0.5">
                            {h.reviewerName ?? h.reviewerEmail}
                          </div>
                          {(h.reason || h.comment) && (
                            <div className="mt-1 text-foreground">
                              {h.reason}
                              {h.comment && (
                                <span className="text-muted-foreground">
                                  {" "}
                                  — {h.comment}
                                </span>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
