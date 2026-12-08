// =========================================================================
// Client Requests — Detail page (read-only rows)
// =========================================================================
// The CSR registers the request; the required tests are added during
// Technical Evaluation. This page therefore displays the test rows
// read-only — whatever TE has recorded — and never offers a way to author
// them from here.
//
// The record is loaded through the `WorkOrderRepository` port, so the page
// reads the same aggregate whether it came from the mock store or the
// backend.

import { useCallback, useEffect, useState } from "react";
import { useParams, useLocation } from "wouter";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { useAdvanceWorkOrder } from "@/presentation/hooks/work-orders/useAdvanceWorkOrder";
import { StatusBadge } from "@/presentation/components/shared/StatusBadge";
import { Button } from "@/shared/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/shared/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/ui/table";
import { ArrowRight, ClipboardList, FlaskConical, Paperclip, Pencil } from "lucide-react";
import { toast } from "sonner";
import { container } from "@/infrastructure/di/container";
import type { WorkOrder, WorkOrderStage } from "@/domain/workOrder/model";
import { formatDateTime } from "@/shared/lib/date-format";
import { clientRequestsLabelsByLanguage } from "@/shared/i18n/domains/client-requests";
import { AttachmentsList } from "@/presentation/components/features/client-requests/AttachmentsPicker";
import { EditClientRequestDialog } from "@/presentation/components/features/client-requests/EditClientRequestDialog";

export default function ClientRequestDetail() {
  const params = useParams<{ "*": string }>();
  const id = (params["*"] ?? "").replace(/\/$/, "");
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const labels = clientRequestsLabelsByLanguage[isRtl ? "ar" : "en"];
  const [, setLocation] = useLocation();

  const { advance, error: advanceError } = useAdvanceWorkOrder();

  // The gate is now SERVER-RESOLVED: `client_requests.write` is read from the
  // signed-in user's permission set, so a tenant-defined role (a slug the
  // SPA has never heard of) that was granted the permission sees the
  // request, while a built-in role that was NOT granted it does not.
  //
  // It MUST be called above the guards below: a hook after an early return
  // changes the hook count between renders (the permission set can change
  // when the server answers), and React then unmounts the whole tree — a
  // white page.
  const permissions = usePermissions();

  const [wo, setWo] = useState<WorkOrder | null>(null);
  const [loaded, setLoaded] = useState(false);
  // The record currently open in the edit dialog. `null` means closed.
  const [editing, setEditing] = useState<WorkOrder | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    if (!id) return;
    const result = await container.workOrders.get(id);
    setWo(result.ok ? result.value : null);
    setLoaded(true);
  }, [id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (!permissions.has("client_requests.write")) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {labels.notAuthorized}
      </div>
    );
  }
  if (!wo) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {loaded ? labels.notFound : "…"}
      </div>
    );
  }

  const stageLabel = (s: WorkOrderStage) => labels.stages[s];

  const canSendToTe = wo.stage === "csr_drafting";

  const handleAdvance = async (toStage: WorkOrderStage, note?: string) => {
    const result = await advance({ workOrderId: wo.id, toStage, note });
    if (result) {
      if (toStage === "te_pending") {
        toast.success(labels.sentToTe);
        // Back to the CSR list, NOT to Technical Evaluation. A technical
        // evaluation is not a separate record — it is THIS work order sitting
        // in the `te_pending` stage, and the CSR still owns it until the
        // quotation flow takes over. `te_pending` is in
        // `CSR_VISIBLE_WORK_ORDER_STAGES`, so the row is still on the list
        // with the stage badge reading "TE Pending Approval".
        setLocation("/client-requests");
      } else {
        toast.success(labels.stageAdvanced);
      }
      void reload();
      return;
    }
    // The transition failed. Show the backend's own message (a 403 role
    // problem, a 400 illegal transition, a 404) rather than failing silently.
    toast.error(advanceError ?? labels.editFailed);
  };

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-semibold tracking-tight font-mono">
              {wo.id}
            </h1>
            <StatusBadge status={wo.stage} />
          </div>
          <p className="text-sm text-muted-foreground">
            {wo.clientName} • {wo.sampleName}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => setEditing(wo)}
            aria-label={`${labels.edit} ${wo.id}`}
          >
            <Pencil className="h-4 w-4 me-1" />
            {labels.edit}
          </Button>
          {wo.stage === "client_requested" && (
            <Button
              variant="outline"
              onClick={() => handleAdvance("csr_drafting")}
            >
              <ArrowRight className="h-4 w-4 me-1" />
              {labels.startTeDraftLong}
            </Button>
          )}
          {canSendToTe && (
            <Button onClick={() => handleAdvance("te_pending")}>
              <ArrowRight className="h-4 w-4 me-1" />
              {labels.sendToTe}
            </Button>
          )}
        </div>
      </div>

      {wo.rejectionReason && (
        <div className="rounded-md border border-red-200 bg-red-50 text-red-900 dark:bg-red-950/30 dark:text-red-200 dark:border-red-800 px-4 py-2 text-sm">
          <strong>{labels.rejectionReason}</strong> {wo.rejectionReason}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">
              <span className="inline-flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-primary" />
                {labels.tests}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>{isRtl ? "الاختبار" : "Test"}</TableHead>
                    <TableHead>{isRtl ? "الجهاز" : "Technique"}</TableHead>
                    <TableHead>{isRtl ? "الحالة" : "Status"}</TableHead>
                    <TableHead>{isRtl ? "المرجع" : "Ref"}</TableHead>
                    <TableHead>{isRtl ? "عدد" : "# Samples"}</TableHead>
                    <TableHead>{isRtl ? "العمود" : "Column"}</TableHead>
                    <TableHead>STD</TableHead>
                    <TableHead>{isRtl ? "الكواشف" : "Reagent"}</TableHead>
                    <TableHead>{isRtl ? "المدة" : "Time"}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {wo.testRows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={10}
                        className="text-center text-sm text-muted-foreground py-6"
                      >
                        {labels.noTestsYet}
                      </TableCell>
                    </TableRow>
                  ) : (
                    wo.testRows.map((r, idx) => (
                      <TableRow key={r.id}>
                        <TableCell className="text-xs text-muted-foreground">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="font-medium">
                          {r.testRequired}
                        </TableCell>
                        <TableCell>{r.techniqueInstrument}</TableCell>
                        <TableCell>{labels.testStatus[r.status]}</TableCell>
                        <TableCell className="text-xs font-mono">
                          {r.reference}
                        </TableCell>
                        <TableCell>{r.numberOfSamples}</TableCell>
                        <TableCell>{r.columnName}</TableCell>
                        <TableCell>{r.std}</TableCell>
                        <TableCell>{r.chemicalReagent}</TableCell>
                        <TableCell>{r.timeFrame}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{labels.requestInfo}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row label={labels.fieldClient} value={wo.clientName} />
            <Row label={labels.fieldSampleType} value={wo.sampleType} />
            <Row label={labels.fieldSampleName} value={wo.sampleName} />
            <Row
              label={labels.fieldDescription}
              value={wo.description || "—"}
            />
            <Row
              label={labels.fieldRequestedBy}
              value={wo.requestedBy || "—"}
            />
            <Row label={labels.fieldAofNumber} value={wo.aofNumber} />
            <Row
              label={labels.fieldReceivedVia}
              value={labels.receivedVia[wo.receivedVia]}
            />
            <Row
              label={labels.fieldRequestedAt}
              value={formatDateTime(wo.requestedAt, language)}
            />
            <div className="pt-2 border-t mt-2">
              <div className="text-xs text-muted-foreground">
                {labels.preparedBy}
              </div>
              <div>
                {wo.preparedByName} • {wo.preparedByPosition}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">
                {labels.checkedBy}
              </div>
              <div>
                {wo.checkedByName} • {wo.checkedByPosition}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            <span className="inline-flex items-center gap-2">
              <Paperclip className="h-4 w-4 text-primary" />
              {labels.attachments}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <AttachmentsList
            workOrderId={wo.id}
            attachments={wo.attachments}
            language={language}
            labels={{
              empty: labels.attachmentNoAttachments,
              download: labels.attachmentDownload,
              downloadFailed: labels.attachmentDownloadFailed,
              view: labels.attachmentView,
              viewFailed: labels.attachmentViewFailed,
              previewUnsupported: labels.attachmentPreviewUnsupported,
              previewLoading: labels.attachmentPreviewLoading,
              previewClose: labels.attachmentPreviewClose,
              previewSize: labels.attachmentPreviewSize,
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{labels.stageHistory}</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-3 ms-4 border-s ps-4">
            {wo.stageHistory.map((h, idx) => (
              <li key={h.id ?? idx} className="relative">
                <span className="absolute -start-[26px] top-1 h-2 w-2 rounded-full bg-primary" />
                <div className="text-sm">
                  <span className="font-medium">{stageLabel(h.stage)}</span>{" "}
                  <span className="text-muted-foreground">
                    {isRtl ? "بواسطة" : "by"} {h.byUserName} ({h.byUserRole}) •{" "}
                    {formatDateTime(h.at, language)}
                  </span>
                </div>
                {h.note && (
                  <div className="text-xs text-muted-foreground">{h.note}</div>
                )}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <div className="text-xs text-muted-foreground">
        {isRtl ? "ملاحظة:" : "Note:"} {labels.teFollowUpNote}
      </div>

      <EditClientRequestDialog
        workOrder={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          // Re-read the record so the page reflects the saved values.
          void reload();
        }}
        isRtl={isRtl}
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2 border-b border-dashed pb-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-end">{value}</span>
    </div>
  );
}
