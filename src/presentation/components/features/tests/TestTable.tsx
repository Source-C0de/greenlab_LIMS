import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow
} from "@/shared/ui/table";
import { Checkbox } from "@/shared/ui/checkbox";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import {
  Users,
  CheckCircle,
  Filter,
  Search,
  LayoutGrid,
} from "lucide-react";
import { TestRowExpandable, type TestTableTest } from "./TestRowExpandable";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";

export type { TestTableTest };

/**
 * The summary row's columns, as PERCENTAGES of the table width.
 *
 * `table-fixed` + a `<colgroup>` is what keeps the table inside the
 * viewport: the columns are then sized by these percentages rather than by
 * their content, so a long test name WRAPS instead of stretching the table
 * and forcing a horizontal scroll.
 *
 * The percentages must sum to 100.
 *
 * `MU` and `Unit` are deliberately NOT here — they are low-value at a
 * glance and they were the two columns that pushed the table past the
 * viewport. Both remain visible in the expanded parameter panel, where
 * there is room for them.
 */
export const TEST_TABLE_COLUMNS = [
  { key: "select", width: "4%" },
  { key: "name", width: "32%" },
  { key: "limit", width: "13%" },
  { key: "result", width: "12%" },
  { key: "reference", width: "16%" },
  { key: "status", width: "10%" },
  { key: "actions", width: "13%" },
] as const;

interface TestTableProps {
  tests: TestTableTest[];
  onViewTest: (id: string) => void;
  onUpdateTest?: (testId: string, patch: Partial<TestTableTest>) => void;
  /**
   * Edit ONE PARAMETER ROW — the test's id and the parameter's id.
   *
   * The parameter's id travels alongside the test's because the edit
   * targets a single row of the test's parameter list.
   */
  onEditTest?: (testId: string, parameterId: string) => void;
  onDeleteTest?: (testId: string) => void;
}

export function TestTable({
  tests,
  onViewTest,
  onUpdateTest,
  onEditTest,
  onDeleteTest,
}: TestTableProps) {
  const { language } = useAppContext();
  const isRtl = language === "ar";

  // The server-resolved permission set (ADR 0011). Writing test results is
  // `tests.write` — a capability, not a role. Gating on the permission means
  // a custom tenant role granted `tests.write` gets Edit / Delete too.
  const permissions = usePermissions();
  const canModifyTest = permissions.has("tests.write");

  return (
    <div className="space-y-4">
      {/* Table Actions/Filters */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className={`absolute h-4 w-4 text-muted-foreground top-1/2 -translate-y-1/2 ${isRtl ? 'right-3' : 'left-3'}`} />
            <Input
              placeholder={isRtl ? "البحث عن اختبار..." : "Filter tests..."}
              className={`${isRtl ? 'pr-9' : 'pl-9'} h-9`}
            />
          </div>
          <Button variant="outline" size="sm" className="h-9">
            <Filter className="mr-2 h-4 w-4" /> {isRtl ? "تصفية" : "Filter"}
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" className="text-muted-foreground h-9">
            <Users className="mr-2 h-4 w-4" /> {isRtl ? "تعيين جماعي" : "Bulk Assign"}
          </Button>
          <Button variant="ghost" size="sm" className="text-muted-foreground h-9">
            <CheckCircle className="mr-2 h-4 w-4" /> {isRtl ? "إكمال جماعي" : "Bulk Complete"}
          </Button>
          <div className="h-6 w-px bg-border mx-1"></div>
          <Button variant="outline" size="icon" className="h-9 w-9">
            <LayoutGrid className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="rounded-xl border shadow-sm overflow-hidden bg-card">
        {/* THE SINGLE SCROLL CONTAINER.
            The `Table` primitive wraps the table in its own `overflow-auto`
            div; it is neutralised with `containerClassName` below so that
            this div is the only scroller. Two scrollers meant the sticky
            header stuck to the inner div — which never scrolls — so it never
            actually stayed pinned.

            `overflow-x-hidden` is what guarantees the "no horizontal scroll"
            rule: the columns are percentage-sized, so they fit by
            construction. */}
        <div className="max-h-[640px] overflow-y-auto overflow-x-hidden">
          <Table className="table-fixed" containerClassName="overflow-visible">
            <colgroup>
              {TEST_TABLE_COLUMNS.map((col) => (
                <col key={col.key} style={{ width: col.width }} />
              ))}
            </colgroup>
            <TableHeader className="sticky top-0 z-10 bg-muted/50">
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead>
                  <Checkbox />
                </TableHead>
                {/* `text-start` overrides the primitive's physical
                    `text-left`, so the header follows the reading
                    direction. */}
                <TableHead className="text-start">{isRtl ? "الاختبار / المعامل" : "Test / Parameter"}</TableHead>
                <TableHead className="text-end">{isRtl ? "الحد" : "Limit"}</TableHead>
                <TableHead className="text-end">{isRtl ? "النتيجة" : "Result"}</TableHead>
                <TableHead className="text-start">{isRtl ? "المرجع" : "Reference"}</TableHead>
                <TableHead className="text-start">{isRtl ? "الحالة" : "Status"}</TableHead>
                <TableHead className="text-end"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tests.flatMap((test) => {
                const params = test.parameters ?? [];
                if (params.length === 0) {
                  // Render a single placeholder row so the test itself stays
                  // visible and editable. This covers tests imported from a
                  // Technical Evaluation (which arrive with parameters=[]).
                  const placeholder = {
                    id: `${test.id}--placeholder`,
                    name: "—",
                    value: "",
                    unit: "",
                    min: null,
                    max: null,
                    status: "pending" as const,
                  };
                  return [
                    <TestRowExpandable
                      key={`${test.id}-placeholder`}
                      test={test}
                      parameter={placeholder as any}
                      onView={onViewTest}
                      // The placeholder is NOT a real parameter — it is the
                      // "this test has no parameters yet" row. Editing it
                      // would open a dialog for a parameter that does not
                      // exist, so no Edit action is offered on it.
                      onEdit={undefined}
                      onDelete={canModifyTest ? onDeleteTest : undefined}
                      canModifyTest={canModifyTest}
                    />,
                  ];
                }
                return params.map((param) => (
                  <TestRowExpandable
                    key={`${test.id}-${param.id}`}
                    test={test}
                    parameter={param}
                    onView={onViewTest}
                    onEdit={canModifyTest ? onEditTest : undefined}
                    onDelete={canModifyTest ? onDeleteTest : undefined}
                    canModifyTest={canModifyTest}
                  />
                ));
              })}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
