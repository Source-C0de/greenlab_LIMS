// =========================================================================
// Technical Evaluation — list page
// =========================================================================
// Shows work orders in TE stages (te_pending, te_approved, te_rejected).
// Role-gated: admin, lab_manager.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { toast } from "sonner";
import { container } from "@/infrastructure/di/container";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { useDuplicateWorkOrder } from "@/presentation/hooks/technical-evaluation/useDuplicateWorkOrder";
import { StatusBadge } from "@/presentation/components/shared/StatusBadge";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import { ClipboardCheck, Search, Eye, Copy } from "lucide-react";
import type { WorkOrder, WorkOrderStage } from "@/domain/workOrder/model";
import { formatDate } from "@/shared/lib/date-format";

export default function TechnicalEvaluationList() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const [, setLocation] = useLocation();
  const { duplicate } = useDuplicateWorkOrder();

  // The gate is now SERVER-RESOLVED: `client_requests.te_decide` is read
  // from the signed-in user's permission set, so a tenant-defined role (a
  // slug the SPA has never heard of) that was granted the permission sees
  // the TE list, while a built-in role that was NOT granted it does not.
  //
  // It MUST be called ABOVE the guard below — for the same reason the
  // `useMemo` below must sit above it: a hook after an early return changes
  // the hook count between renders (the permission set can change when the
  // server answers), and React then unmounts the whole tree — a white page.
  const permissions = usePermissions();

  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<"all" | WorkOrderStage>("all");

  // The list is SERVER-paginated in API mode and paginated in memory in mock
  // mode — both go through the `WorkOrderRepository` port, so this page does
  // not know which one it is talking to.
  const [rows, setRows] = useState<readonly WorkOrder[]>([]);
  const [query, setQuery] = useState<{ search: string; stage?: string }>({
    search: "",
  });

  const reload = useCallback(
    async (next: { search: string; stage?: string }): Promise<void> => {
      const result = await container.workOrders.list({
        search: next.search,
        stage: next.stage,
        limit: 200,
        offset: 0,
      });
      if (result.ok) {
        setRows(result.value.items);
      }
    },
    [],
  );

  useEffect(() => {
    void reload(query);
  }, [reload, query]);

  // The page shows the three TE stages only. The server's `stage` param
  // filters to exactly one stage, so the TE-stage restriction is applied to
  // the returned page.
  //
  // `useMemo` must sit ABOVE the role guard below: a hook after an early
  // return changes the hook count between renders (the role can change at
  // runtime), and React then unmounts the whole tree — a white page.
  const filtered = useMemo(() => {
    const teStages: WorkOrderStage[] = [
      "te_pending",
      "te_approved",
      "te_rejected",
    ];
    return rows
      .filter((w) => teStages.includes(w.stage))
      .filter((w) => (stageFilter === "all" ? true : w.stage === stageFilter))
      .sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : -1));
  }, [rows, stageFilter]);

  if (!permissions.has("client_requests.te_decide")) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {isRtl ? "غير مصرح" : "Not authorized."}
      </div>
    );
  }

  const submittedAt = (w: WorkOrder) => {
    const e = [...w.stageHistory]
      .reverse()
      .find((h) => h.stage === "te_pending");
    return formatDate(e ? e.at : w.requestedAt, language);
  };

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <ClipboardCheck className="h-6 w-6 text-primary" />
          {isRtl ? "التقييم الفني" : "Technical Evaluation"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isRtl
            ? "مراجعة المسودات الفنية واعتمادها أو رفضها"
            : "Review and approve / reject technical evaluation drafts."}
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setQuery((q) => ({ ...q, search: e.target.value }));
            }}
            placeholder={
              isRtl
                ? "ابحث بالمعرّف أو العميل أو رقم AOF"
                : "Search by ID, client, AOF no."
            }
            className="ps-9"
          />
        </div>
        <Select
          value={stageFilter}
          onValueChange={(v) => {
            const next = v as "all" | WorkOrderStage;
            setStageFilter(next);
            setQuery((q) => ({ ...q, stage: next === "all" ? undefined : next }));
          }}
        >
          <SelectTrigger className="w-full sm:w-56">
            <SelectValue placeholder={isRtl ? "كل المراحل" : "All stages"} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {isRtl ? "كل المراحل" : "All stages"}
            </SelectItem>
            <SelectItem value="te_pending">
              {isRtl ? "بانتظار الموافقة" : "Pending"}
            </SelectItem>
            <SelectItem value="te_approved">
              {isRtl ? "معتمد" : "Approved"}
            </SelectItem>
            <SelectItem value="te_rejected">
              {isRtl ? "مرفوض" : "Rejected"}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{isRtl ? "المعرّف" : "ID"}</TableHead>
              <TableHead>{isRtl ? "العميل" : "Client"}</TableHead>
              <TableHead>{isRtl ? "العينة" : "Sample"}</TableHead>
              <TableHead>{isRtl ? "المرحلة" : "Stage"}</TableHead>
              <TableHead>
                {isRtl ? "وصلت في" : "Submitted"}
              </TableHead>
              <TableHead className="text-end">
                {isRtl ? "إجراءات" : "Actions"}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="text-center text-sm text-muted-foreground py-6"
                >
                  {isRtl ? "لا توجد تقييمات" : "No technical evaluations."}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((wo) => (
                <TableRow key={wo.id}>
                  <TableCell className="font-mono font-medium text-primary whitespace-nowrap">
                    <Link to={`/technical-evaluation/${wo.id}`}>{wo.id}</Link>
                  </TableCell>
                  <TableCell>{wo.clientName}</TableCell>
                  <TableCell>{wo.sampleName}</TableCell>
                  <TableCell>
                    <StatusBadge status={wo.stage} />
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {submittedAt(wo)}
                  </TableCell>
                  <TableCell className="text-end">
                    <div className="flex justify-end gap-1">
                      <Button asChild variant="outline" size="icon">
                        <Link to={`/technical-evaluation/${wo.id}`}>
                          <Eye className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-7 w-7 text-sky-700 border-sky-200 hover:bg-sky-50"
                        title={isRtl ? "تكرار" : "Duplicate"}
                        aria-label={
                          isRtl ? `تكرار ${wo.id}` : `Duplicate ${wo.id}`
                        }
                        disabled={!permissions.has("client_requests.te_decide")}
                        onClick={() => {
                          void (async () => {
                            const result = await duplicate(wo.id);
                            if (result) {
                              toast.success(
                                isRtl
                                  ? `تم التكرار باسم ${result.newId}`
                                  : `Duplicated as ${result.newId}`,
                              );
                              setLocation(
                                `/technical-evaluation/${result.newId}`,
                              );
                              void reload(query);
                            } else {
                              toast.error(
                                isRtl ? "فشل التكرار" : "Duplicate failed",
                              );
                            }
                          })();
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}