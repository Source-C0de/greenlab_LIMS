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

interface TestTableProps {
  tests: TestTableTest[];
  onViewTest: (id: string) => void;
  onUpdateTest?: (testId: string, patch: Partial<TestTableTest>) => void;
  onEditTest?: (testId: string) => void;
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
        <div className="max-h-[640px] overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted/50">
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead className="w-10">
                  <Checkbox />
                </TableHead>
                <TableHead className="w-[260px]">{isRtl ? "الاختبار / المعامل" : "Test / Parameter"}</TableHead>
                <TableHead className="w-[140px]">{isRtl ? "الحد" : "Limit"}</TableHead>
                <TableHead className="w-[120px]">{isRtl ? "النتيجة" : "Result"}</TableHead>
                <TableHead className="w-[90px]">{isRtl ? "الوحدة" : "Unit"}</TableHead>
                <TableHead className="w-[90px]">{isRtl ? "MU" : "MU"}</TableHead>
                <TableHead className="w-[140px]">{isRtl ? "المرجع" : "Reference"}</TableHead>
                <TableHead className="w-[120px]">{isRtl ? "الحالة" : "Status"}</TableHead>
                <TableHead className="text-right w-16"></TableHead>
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
                      onEdit={canModifyTest ? onEditTest : undefined}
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
