// =========================================================================
// TeTestRowsList — the loading / error / empty / list states of a
// Technical Evaluation's test rows.
//
// Shared by `CreateQuotationFromTeDialog` and `AddTestFromTeDialog`: the
// three states and their messages are identical, so only the row rendering
// differs and that is passed in as `renderRow`.
// =========================================================================

import type { ReactNode } from "react";

interface TeTestRowsListProps {
  names: string[];
  loading: boolean;
  error: string | null;
  isRtl: boolean;
  /** Renders one test name. */
  renderRow: (name: string, index: number) => ReactNode;
}

export function TeTestRowsList({
  names,
  loading,
  error,
  isRtl,
  renderRow,
}: TeTestRowsListProps) {
  if (loading) {
    return (
      <div className="text-center text-sm text-muted-foreground py-6">
        {isRtl ? "جارٍ تحميل الاختبارات…" : "Loading tests…"}
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center text-sm text-destructive py-6">
        {isRtl
          ? "تعذّر تحميل اختبارات التقييم الفني."
          : "Could not load the TE's tests."}
      </div>
    );
  }

  if (names.length === 0) {
    return (
      <div className="text-center text-sm text-muted-foreground py-6">
        {isRtl
          ? "لا توجد أسماء اختبارات في هذا التقييم."
          : "No test names in this TE."}
      </div>
    );
  }

  return <>{names.map((name, idx) => renderRow(name, idx))}</>;
}
