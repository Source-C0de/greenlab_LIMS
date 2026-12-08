// =========================================================================
// Client Requests — list page
// =========================================================================
// Shows the work orders the CSR still owns: the early pipeline stages
// (client_requested, csr_drafting, te_pending, te_rejected) plus
// te_approved. Role-gated: admin, lab_manager, receptionist.
//
// A request stays on this page after technical evaluation approves it —
// the CSR still owns it until it moves on to the quotation flow. The
// quotation/sales stages are NOT shown here; those pages own them there.
//
// The list is SERVER-paginated in API mode and paginated in memory in mock
// mode — both go through the `WorkOrderRepository` port, so this page does
// not know which one it is talking to.

import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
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
import { Plus, Search, ClipboardList, Eye, Pencil } from "lucide-react";
import { toast } from "sonner";
import { container } from "@/infrastructure/di/container";
import type { WorkOrder, WorkOrderStage } from "@/domain/workOrder/model";
import { CSR_VISIBLE_WORK_ORDER_STAGES } from "@/domain/workOrder/model";
import { clientRequestsLabelsByLanguage } from "@/shared/i18n/domains/client-requests";
import { formatDateTime } from "@/shared/lib/date-format";
import { useAdvanceWorkOrder } from "@/presentation/hooks/work-orders/useAdvanceWorkOrder";
import { EditClientRequestDialog } from "@/presentation/components/features/client-requests/EditClientRequestDialog";

export default function ClientRequestsList() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const labels = clientRequestsLabelsByLanguage[isRtl ? "ar" : "en"];

  // The gate is now SERVER-RESOLVED: `client_requests.write` is read from the
  // signed-in user's permission set, so a tenant-defined role (a slug the
  // SPA has never heard of) that was granted the permission sees the list,
  // while a built-in role that was NOT granted it does not.
  //
  // It MUST be called above the guard below: a hook after an early return
  // changes the hook count between renders (the permission set can change
  // when the server answers), and React then unmounts the whole tree — a
  // white page.
  const permissions = usePermissions();

  const { advance, error: advanceError } = useAdvanceWorkOrder();
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<"all" | WorkOrderStage>("all");

  // The stage filter stays client-side: the page shows the stages the CSR
  // still owns, and the server's `stage` param filters to exactly one stage.
  // The port's `list` therefore gets a stage filter only when one is
  // selected, and the visible-stage restriction is applied to the returned
  // page.
  const [page, setPage] = useState<{
    items: WorkOrder[];
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState<{ search: string; stage?: string }>({
    search: "",
  });

  // The record currently open in the edit dialog. `null` means closed.
  const [editing, setEditing] = useState<WorkOrder | null>(null);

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
          // `te_approved` MUST stay visible: a request that disappears from
          // the CSR's list the moment TE approves it reads as lost work. The
          // server returns every stage, so the restriction is applied here.
          const items = result.value.items.filter((wo) =>
            CSR_VISIBLE_WORK_ORDER_STAGES.includes(wo.stage),
          );
          // NOTE ON COUNTS: the server's `total` counts EVERY stage, so it
          // disagrees with the filtered rows and is not carried here. The
          // page renders the rows it has and no total, so there is nothing
          // for the count to contradict.
          //
          // The list is capped at 200 rows (the backend's `limit` ceiling).
          // A lab with more CSR-visible requests than that would see a
          // truncated table — it needs pagination controls, not a count
          // that would quietly under-report.
          setPage({ items });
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

  if (!permissions.has("client_requests.write")) {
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
      return;
    }
    // The transition failed. Surface WHY — the backend's own message (a 403
    // role problem, a 400 illegal transition, a 404) — rather than letting
    // the click fail silently.
    toast.error(advanceError ?? labels.editFailed);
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
            {CSR_VISIBLE_WORK_ORDER_STAGES.map((s) => (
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
                    {formatDateTime(wo.requestedAt, language)}
                  </TableCell>
                  <TableCell className="text-end">
                    <div className="flex justify-end gap-1">
                      <Button asChild variant="outline" size="icon">
                        <Link to={`/client-requests/${wo.id}`}>
                          <Eye className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => setEditing(wo)}
                        aria-label={`${labels.edit} ${wo.id}`}
                        title={labels.edit}
                      >
                        <Pencil className="h-3.5 w-3.5" />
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

      <EditClientRequestDialog
        workOrder={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          // Re-read the list so the row reflects the saved values.
          void reload(query);
        }}
        isRtl={isRtl}
      />
    </div>
  );
}
