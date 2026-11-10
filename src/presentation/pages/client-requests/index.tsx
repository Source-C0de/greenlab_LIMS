// =========================================================================
// Client Requests — list page
// =========================================================================
// Shows work orders in the early pipeline stages (client_requested, csr_drafting,
// te_pending, te_rejected). Role-gated: admin, lab_manager, receptionist.
//
// The list is SERVER-paginated in API mode and paginated in memory in mock
// mode — both go through the `WorkOrderRepository` port, so this page does
// not know which one it is talking to.

import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { useAppContext } from "@/presentation/providers/AppContext";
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
import { Plus, Search, ClipboardList, Eye } from "lucide-react";
import { toast } from "sonner";
import { container } from "@/infrastructure/di/container";
import type { WorkOrder, WorkOrderStage } from "@/domain/workOrder/model";
import { EARLY_WORK_ORDER_STAGES } from "@/domain/workOrder/model";
import { clientRequestsLabelsByLanguage } from "@/shared/i18n/domains/client-requests";
import { useAdvanceWorkOrder } from "@/presentation/hooks/work-orders/useAdvanceWorkOrder";

const ALLOWED_ROLES = new Set(["admin", "lab_manager", "receptionist"]);

export default function ClientRequestsList() {
  const { currentRole, language } = useAppContext();
  const isRtl = language === "ar";
  const labels = clientRequestsLabelsByLanguage[isRtl ? "ar" : "en"];

  const { advance } = useAdvanceWorkOrder();
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<"all" | WorkOrderStage>("all");

  // The stage filter stays client-side: the page shows the four EARLY stages
  // only, and the server's `stage` param filters to exactly one stage. The
  // port's `list` therefore gets a stage filter only when one is selected,
  // and the early-stage restriction is applied to the returned page.
  const [page, setPage] = useState<{
    items: WorkOrder[];
    total: number;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState<{ search: string; stage?: string }>({
    search: "",
  });

  const reload = useCallback(
    async (next: { search: string; stage?: string }): Promise<void> => {
      setLoading(true);
      try {
        const result = await container.workOrders.list({
          search: next.search,
          stage: next.stage,
          limit: 200,
          offset: 0,
        });
        if (result.ok) {
          setPage({
            items: result.value.items.filter((wo) =>
              EARLY_WORK_ORDER_STAGES.includes(wo.stage),
            ),
            total: result.value.total,
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  // Load on mount and whenever the filters change.
  useEffect(() => {
    void reload(query);
  }, [reload, query]);

  if (!ALLOWED_ROLES.has(currentRole)) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {labels.notAuthorizedToView}
      </div>
    );
  }

  const stageLabel = (s: WorkOrderStage) => labels.stages[s];

  const handleAdvanceToCsrDrafting = async (wo: WorkOrder) => {
    const result = await advance({
      workOrderId: wo.id,
      toStage: "csr_drafting",
      note: isRtl ? "بدء المسودة الفنية" : "Started TE draft",
    });
    if (result) {
      toast.success(
        labels.teDraftStarted.replace("{{id}}", wo.id),
      );
      void reload(query);
    }
  };

  const handleSearch = (value: string) => {
    setSearch(value);
    setQuery((q) => ({ ...q, search: value }));
  };

  const handleStageFilter = (value: "all" | WorkOrderStage) => {
    setStageFilter(value);
    setQuery((q) => ({
      ...q,
      stage: value === "all" ? undefined : value,
    }));
  };

  const rows = page?.items ?? [];

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <ClipboardList className="h-6 w-6 text-primary" />
            {labels.title}
          </h1>
          <p className="text-sm text-muted-foreground">{labels.subtitle}</p>
        </div>
        <Button asChild>
          <Link to="/client-requests/new">
            <Plus className="h-4 w-4 me-1" />
            {labels.newRequest}
          </Link>
        </Button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => handleSearch(e.target.value)}
            placeholder={labels.searchPlaceholder}
            className="ps-9"
          />
        </div>
        <Select
          value={stageFilter}
          onValueChange={(v) => handleStageFilter(v as "all" | WorkOrderStage)}
        >
          <SelectTrigger className="w-full sm:w-56">
            <SelectValue placeholder={labels.allStages} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{labels.allStages}</SelectItem>
            {EARLY_WORK_ORDER_STAGES.map((s) => (
              <SelectItem key={s} value={s}>
                {stageLabel(s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{labels.columnId}</TableHead>
              <TableHead>{labels.columnClient}</TableHead>
              <TableHead>{labels.columnSample}</TableHead>
              <TableHead>{labels.columnAof}</TableHead>
              <TableHead>{labels.columnStage}</TableHead>
              <TableHead>{labels.columnRequested}</TableHead>
              <TableHead className="text-end">{labels.columnActions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="text-center text-sm text-muted-foreground py-6"
                >
                  {loading ? "…" : labels.noRequests}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((wo) => (
                <TableRow key={wo.id}>
                  <TableCell className="font-mono font-medium text-primary whitespace-nowrap">
                    <Link to={`/client-requests/${wo.id}`}>{wo.id}</Link>
                  </TableCell>
                  <TableCell>{wo.clientName}</TableCell>
                  <TableCell>{wo.sampleName}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {wo.aofNumber}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={wo.stage} />
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {wo.requestedAt}
                  </TableCell>
                  <TableCell className="text-end">
                    <div className="flex justify-end gap-1">
                      <Button asChild variant="outline" size="icon">
                        <Link to={`/client-requests/${wo.id}`}>
                          <Eye className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                      {wo.stage === "client_requested" && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleAdvanceToCsrDrafting(wo)}
                        >
                          {labels.startTeDraft}
                        </Button>
                      )}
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
