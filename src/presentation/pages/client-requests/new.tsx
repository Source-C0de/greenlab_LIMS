// =========================================================================
// Client Requests — New Request form
// =========================================================================
// The CSR registers the request: who it is for, what the sample is, and any
// supporting documents (PDF / docs / images) the client sent along.
//
// Tests are NOT chosen here. Per the current process the request is created
// with an empty test list and the required tests are added during Technical
// Evaluation, where the lab manager picks them from the catalog or enters
// them by hand.
//
// The client list is loaded through the `ClientRepository` port, so the form
// works against the mock directory or the real one. A manually typed client
// has no id — only its name travels with the request.

import { useState } from "react";
import { useLocation } from "wouter";
import { useAppContext } from "@/presentation/providers/AppContext";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { sampleTypes } from "@/infrastructure/mock/data";
import { container } from "@/infrastructure/di/container";
import type { AttachmentDraft, WorkOrderReceivedVia } from "@/domain/workOrder/model";
import { WORK_ORDER_RECEIVED_VIA } from "@/domain/workOrder/model";
import { useCreateWorkOrder } from "@/presentation/hooks/work-orders/useCreateWorkOrder";
import { useAdvanceWorkOrder } from "@/presentation/hooks/work-orders/useAdvanceWorkOrder";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Textarea } from "@/shared/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import { ClipboardList, Save, ArrowRight, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { clientRequestsLabelsByLanguage } from "@/shared/i18n/domains/client-requests";
import { ClientCombobox, type ClientSelection } from "@/presentation/components/features/client-requests/ClientCombobox";
import {
  AttachmentsPicker,
} from "@/presentation/components/features/client-requests/AttachmentsPicker";

import { todayDate } from "@/shared/lib/date-format";
import { useClients } from "@/presentation/hooks/useClients";
import { usePreparedBy } from "@/presentation/hooks/usePreparedBy";

export default function NewClientRequest() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const labels = clientRequestsLabelsByLanguage[isRtl ? "ar" : "en"];
  const [, setLocation] = useLocation();

  const { create, error: createError } = useCreateWorkOrder();
  const { advance, error: advanceError } = useAdvanceWorkOrder();

  // The gate is now SERVER-RESOLVED: `client_requests.write` is read from the
  // signed-in user's permission set, so a tenant-defined role (a slug the
  // SPA has never heard of) that was granted the permission may file a
  // request, while a built-in role that was NOT granted it may not.
  //
  // Like `usePreparedBy` below, this MUST be called BEFORE the guard: a
  // hook after an early return breaks the rules of hooks and blanks the page.
  const permissions = usePermissions();

  // The "Prepared by" stamp — the signed-in user, resolved once and shown
  // read-only. This must be called BEFORE the role guard below: a hook
  // after an early return breaks the rules of hooks.
  const preparedBy = usePreparedBy(isRtl);

  const [client, setClient] = useState<ClientSelection | null>(null);
  const [sampleName, setSampleName] = useState("");
  const [sampleType, setSampleType] = useState("Food");
  const [description, setDescription] = useState("");
  const [requestedBy, setRequestedBy] = useState("");
  const [aofNumber, setAofNumber] = useState("NA");
  const [receivedVia, setReceivedVia] =
    useState<WorkOrderReceivedVia>("email");
  const [requestedAt, setRequestedAt] = useState(
    todayDate(),
  );
  const [checkedByName, setCheckedByName] = useState("Dr. Shymaa Ali");
  const [checkedByPosition, setCheckedByPosition] = useState("CHEM. LM");

  // Files the client sent with the request (metadata only — see
  // AttachmentsPicker).
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);

  // Guards against a double submit: the create + optional advance is two
  // round-trips, and a second click would file the request twice.
  const [submitting, setSubmitting] = useState(false);

  // Load the client directory through the port. The mock adapter maps the
  // seed fixture onto the domain model; the HTTP adapter would read the real
  // `clients` table. A failure leaves the list empty — the combobox still
  // offers the manual-entry option, so the CSR can file a request either way.
  const { clients } = useClients();

  if (!permissions.has("client_requests.write")) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        {labels.notAuthorizedToCreate}
      </div>
    );
  }

  const handleSubmit = async (alsoStartDraft: boolean) => {
    if (!client || !sampleName) {
      toast.error(labels.fillClientAndSample);
      return;
    }
    // "Requested by" is required — the request must name who asked for it.
    if (!requestedBy.trim()) {
      toast.error(labels.requestedByRequired);
      return;
    }
    if (submitting) return;
    setSubmitting(true);

    // An existing directory client keeps its id. A manually typed client has
    // no id — only the name travels with the request.
    const existing =
      client.kind === "existing"
        ? clients.find((c) => c.id === client.clientId)
        : undefined;
    const clientId = existing?.id ?? null;
    const clientName =
      existing?.[isRtl ? "nameAr" : "nameEn"] ??
      (client.kind === "manual" ? client.name : "");

    const wo = await create({
      clientId,
      clientName,
      sampleType,
      sampleName,
      description,
      requestedBy,
      aofNumber,
      receivedVia,
      requestedAt,
      // Tests are added during Technical Evaluation.
      testRows: [],
      attachments: [],
      preparedByName: preparedBy.name,
      preparedByPosition: preparedBy.position,
      checkedByName,
      checkedByPosition,
    });

    if (!wo) {
      // Surface the backend's own message. The generic "Failed to create
      // request" hid the real cause (an expired session, an invalid client,
      // a rejected field) and left the CSR with nothing to act on.
      toast.error(createError ?? labels.createFailed);
      setSubmitting(false);
      return;
    }

    // The files travel in ONE multipart request now that the work order
    // exists — the header is created first, then the bytes are uploaded
    // against its id.
    if (attachments.length > 0) {
      const upload = await container.workOrders.uploadAttachments(
        wo.id,
        attachments.map((a) => a.file),
      );
      if (!upload.ok) {
        toast.error(labels.attachmentUploadFailed);
        setSubmitting(false);
        return;
      }
      toast.success(labels.attachmentUploaded);
    }

    if (alsoStartDraft) {
      const advanced = await advance({
        workOrderId: wo.id,
        toStage: "csr_drafting",
        note: isRtl ? "بدء المسودة الفنية" : "Started TE draft",
      });
      if (!advanced) {
        // The request itself was created — only the stage transition failed.
        // Report it instead of claiming the whole save failed, and send the
        // user to the detail page where the request actually lives.
        toast.error(advanceError ?? labels.stageAdvanced);
        toast.success(labels.created.replace("{{id}}", wo.id));
        setLocation(`/client-requests/${wo.id}`);
        return;
      }
    }

    toast.success(labels.created.replace("{{id}}", wo.id));
    setLocation(`/client-requests/${wo.id}`);
  };

  return (
    // The direction is pinned to the APP LANGUAGE, not to the content of each
    // field. `dir` is inherited, so without this the whole form inherits
    // `<html dir="rtl">` and typing English into "Sample name" inserts the
    // characters right-to-left.
    //
    // `dir="auto"` is NOT the answer: an empty input has no content to derive
    // a direction from, and the caret would jump when the first character is
    // typed. The labels around the field are in the app language, so the field
    // follows the app language too.
    <div className="space-y-4 p-4 md:p-6" dir={isRtl ? "rtl" : "ltr"}>
      <div className="flex items-center gap-2">
        <ClipboardList className="h-6 w-6 text-primary" />
        <h1 className="text-2xl font-semibold tracking-tight">
          {labels.newTitle}
        </h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{labels.clientAndSample}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>{labels.fieldClient} *</Label>
            <ClientCombobox
              value={client}
              onChange={setClient}
              isRtl={isRtl}
              clients={clients}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{labels.fieldSampleType} *</Label>
            <Select value={sampleType} onValueChange={setSampleType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sampleTypes.map((s) => (
                  <SelectItem key={s.type} value={s.type}>
                    {s.type}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{labels.fieldSampleName} *</Label>
            <Input
              value={sampleName}
              onChange={(e) => setSampleName(e.target.value)}
              placeholder={isRtl ? "مثلاً: شوكولاتة" : "e.g. Chocolate"}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{labels.fieldDescription}</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{labels.requestMetadata}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-requested-by">{labels.fieldRequestedBy} *</Label>
            <Input
              id="new-requested-by"
              value={requestedBy}
              onChange={(e) => setRequestedBy(e.target.value)}
              aria-required="true"
            />
          </div>
          <div className="space-y-1.5">
            <Label>{labels.fieldAofNumber}</Label>
            <Input
              value={aofNumber}
              onChange={(e) => setAofNumber(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{labels.fieldReceivedVia}</Label>
            <Select
              value={receivedVia}
              onValueChange={(v) =>
                setReceivedVia(v as WorkOrderReceivedVia)
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WORK_ORDER_RECEIVED_VIA.map((v) => (
                  <SelectItem key={v} value={v}>
                    {labels.receivedVia[v]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{labels.fieldRequestedAt}</Label>
            <Input
              type="date"
              value={requestedAt}
              onChange={(e) => setRequestedAt(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            <span className="inline-flex items-center gap-2">
              <Paperclip className="h-4 w-4 text-primary" />
              {labels.attachments}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {labels.attachmentsHelp}
          </p>
          <AttachmentsPicker
            files={attachments}
            onChange={setAttachments}
            labels={{
              dropHere: labels.attachmentDropHere,
              formats: labels.attachmentFormats,
              browse: labels.attachmentBrowse,
              remove: labels.attachmentRemove,
              count: labels.attachmentCount.replace(
                "{{count}}",
                String(attachments.length),
              ),
              empty: labels.attachmentEmpty,
              tooLarge: labels.attachmentTooLarge,
              badType: labels.attachmentBadType,
              duplicate: labels.attachmentDuplicate,
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{labels.signatures}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-prepared-by">{labels.fieldPreparedByName}</Label>
            <Input
              id="new-prepared-by"
              value={preparedBy.name}
              readOnly
              className="bg-muted"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="new-prepared-by-position">
              {labels.fieldPreparedByPosition}
            </Label>
            <Input
              id="new-prepared-by-position"
              value={preparedBy.position}
              readOnly
              className="bg-muted"
            />
          </div>
          <div className="space-y-1.5">
            <Label>{labels.fieldCheckedByName}</Label>
            <Input
              value={checkedByName}
              onChange={(e) => setCheckedByName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{labels.fieldCheckedByPosition}</Label>
            <Input
              value={checkedByPosition}
              onChange={(e) => setCheckedByPosition(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <Button
          variant="outline"
          onClick={() => void handleSubmit(false)}
          disabled={submitting}
        >
          <Save className="h-4 w-4 me-1" />
          {labels.saveAsRequest}
        </Button>
        <Button
          onClick={() => void handleSubmit(true)}
          disabled={submitting}
        >
          <ArrowRight className="h-4 w-4 me-1" />
          {labels.saveAndStartTeDraft}
        </Button>
      </div>
    </div>
  );
}
