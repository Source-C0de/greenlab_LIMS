// =========================================================================
// EditClientRequestDialog — edit a client request's header fields.
// =========================================================================
// The backend already supports this: `PATCH /client-requests/{id}` takes a
// `WorkOrderUpdate` body. This dialog is the missing UI for it.
//
// WHAT IS EDITABLE, AND WHY NOT MORE
// ----------------------------------
// The editable set is exactly the backend's `WorkOrderUpdate` schema. Two
// fields are deliberately NOT editable here:
//
//   * `stage` — the backend does not accept it on a PATCH at all. Stage
//     changes must go through `POST /client-requests/{id}/transitions`,
//     which enforces the state machine, writes a `WorkOrderStageHistory` row
//     and emits an audit event. Accepting it on a PATCH would bypass all
//     three.
//   * `rejection_reason` — it is set and cleared by the transition endpoint
//     (an approval clears a stale rejection reason). Sending it on a PATCH
//     would be a 422: the backend's schema has no such field.
//
// THE CLIENT FIELD
// ----------------
// A request may name a client that is not in the directory (the CSR types
// the name by hand), in which case only the name travels and `clientId` is
// null. `ClientCombobox` models exactly that with its
// `{ kind: "existing" } | { kind: "manual" }` union, so it is reused
// unchanged.
//
// FEEDBACK
// --------
// A successful save shows a success toast. A failed save shows the
// BACKEND's own message — not a generic "something went wrong" — because the
// usual causes are a 403 (role), a 422 (validation) or a 404 (deleted
// record), and the operator needs to know which one it was.

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { container } from "@/infrastructure/di/container";
import { sampleTypes } from "@/infrastructure/mock/data";
import type { Client } from "@/domain/client/model";
import type {
  WorkOrder,
  WorkOrderReceivedVia,
} from "@/domain/workOrder/model";
import { WORK_ORDER_RECEIVED_VIA } from "@/domain/workOrder/model";
import { describeRepositoryError } from "@/infrastructure/api/errors";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  ClientCombobox,
  type ClientSelection,
} from "@/presentation/components/features/client-requests/ClientCombobox";
import { clientRequestsLabelsByLanguage } from "@/shared/i18n/domains/client-requests";

/** The form state — every field the backend's `WorkOrderUpdate` accepts. */
interface EditForm {
  client: ClientSelection | null;
  sampleType: string;
  sampleName: string;
  description: string;
  requestedBy: string;
  aofNumber: string;
  receivedVia: WorkOrderReceivedVia;
  preparedByName: string;
  preparedByPosition: string;
  checkedByName: string;
  checkedByPosition: string;
}

interface EditClientRequestDialogProps {
  /** The request being edited. `null` closes the dialog. */
  workOrder: WorkOrder | null;
  /** Called when the dialog closes, for any reason. */
  onClose: () => void;
  /** Called after a successful save, with the saved record. */
  onSaved: (saved: WorkOrder) => void;
  isRtl: boolean;
}

/** Seed the form from the record. */
function toForm(wo: WorkOrder): EditForm {
  return {
    client: wo.clientId
      ? { kind: "existing", clientId: wo.clientId }
      : { kind: "manual", name: wo.clientName },
    sampleType: wo.sampleType,
    sampleName: wo.sampleName,
    description: wo.description,
    requestedBy: wo.requestedBy,
    aofNumber: wo.aofNumber,
    receivedVia: wo.receivedVia,
    preparedByName: wo.preparedByName,
    preparedByPosition: wo.preparedByPosition,
    checkedByName: wo.checkedByName,
    checkedByPosition: wo.checkedByPosition,
  };
}

export function EditClientRequestDialog({
  workOrder,
  onClose,
  onSaved,
  isRtl,
}: EditClientRequestDialogProps) {
  const labels = clientRequestsLabelsByLanguage[isRtl ? "ar" : "en"];

  const [form, setForm] = useState<EditForm | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Re-seed the form whenever a different record is opened.
  useEffect(() => {
    if (workOrder) {
      setForm(toForm(workOrder));
      setError(null);
    }
  }, [workOrder]);

  // The client directory is loaded through the port, so the dialog works
  // against the mock directory or the real one. A failure leaves the list
  // empty — the combobox still offers the manual-entry option.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await container.clients.list({ limit: 200 });
      if (cancelled) return;
      if (result.ok) setClients([...result.value.items]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const sampleTypeOptions = useMemo(
    () => sampleTypes.map((s) => s.type),
    [],
  );

  const set = <K extends keyof EditForm>(key: K, value: EditForm[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
  };

  const clientName = useMemo(() => {
    const selection = form?.client;
    if (!selection) return "";
    if (selection.kind === "manual") return selection.name;
    const c = clients.find((x) => x.id === selection.clientId);
    return c ? (isRtl ? c.nameAr : c.nameEn) : "";
  }, [form, clients, isRtl]);

  const handleSave = async () => {
    if (!workOrder || !form) return;

    // The client name is the only field the backend requires — a request
    // with no client would be anonymous.
    const trimmedClient = clientName.trim();
    if (!trimmedClient) {
      setError(labels.editClientRequired);
      toast.error(labels.editClientRequired);
      return;
    }

    if (saving) return;
    setSaving(true);
    setError(null);

    try {
      const result = await container.workOrders.update(workOrder.id, {
        clientId:
          form.client?.kind === "existing" ? form.client.clientId : null,
        clientName: trimmedClient,
        sampleType: form.sampleType,
        sampleName: form.sampleName,
        description: form.description,
        requestedBy: form.requestedBy,
        aofNumber: form.aofNumber,
        receivedVia: form.receivedVia,
        preparedByName: form.preparedByName,
        preparedByPosition: form.preparedByPosition,
        checkedByName: form.checkedByName,
        checkedByPosition: form.checkedByPosition,
      });

      if (result.ok) {
        toast.success(labels.editSaved.replace("{{id}}", workOrder.id));
        onSaved(result.value);
        onClose();
        return;
      }

      // The failure branch carries the BACKEND's message. A generic
      // "failed to update" hides the real cause (a 403 role problem, a 422
      // validation failure, a 404) and leaves the operator with nothing to
      // act on.
      const message = describeRepositoryError(
        result.error,
        isRtl ? "ar" : "en",
      );
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={workOrder !== null && form !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-[640px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-primary" />
            {labels.editRequest}
          </DialogTitle>
          <DialogDescription>{labels.editDescription}</DialogDescription>
        </DialogHeader>

        {form && (
          <div className="space-y-4">
            {/* --- client --- */}
            <div className="space-y-2">
              <Label>{labels.fieldClient}</Label>
              <ClientCombobox
                value={form.client}
                onChange={(selection) => set("client", selection)}
                isRtl={isRtl}
                clients={clients}
              />
              {error && (
                <p className="text-sm text-destructive">{error}</p>
              )}
            </div>

            {/* --- sample --- */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-sample-type">
                  {labels.fieldSampleType}
                </Label>
                <Select
                  value={form.sampleType}
                  onValueChange={(v) => set("sampleType", v)}
                >
                  <SelectTrigger id="edit-sample-type">
                    <SelectValue placeholder={labels.fieldSampleType} />
                  </SelectTrigger>
                  <SelectContent>
                    {sampleTypeOptions.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-sample-name">
                  {labels.fieldSampleName}
                </Label>
                <Input
                  id="edit-sample-name"
                  value={form.sampleName}
                  onChange={(e) => set("sampleName", e.target.value)}
                />
              </div>
            </div>

            {/* --- description --- */}
            <div className="space-y-2">
              <Label htmlFor="edit-description">{labels.fieldDescription}</Label>
              <Textarea
                id="edit-description"
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                rows={3}
              />
            </div>

            {/* --- metadata --- */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-requested-by">
                  {labels.fieldRequestedBy}
                </Label>
                <Input
                  id="edit-requested-by"
                  value={form.requestedBy}
                  onChange={(e) => set("requestedBy", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-aof-number">{labels.fieldAofNumber}</Label>
                <Input
                  id="edit-aof-number"
                  value={form.aofNumber}
                  onChange={(e) => set("aofNumber", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{labels.fieldReceivedVia}</Label>
                <Select
                  value={form.receivedVia}
                  onValueChange={(v) =>
                    set("receivedVia", v as WorkOrderReceivedVia)
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={labels.fieldReceivedVia} />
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
            </div>

            {/* --- signatures --- */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-prepared-by">
                  {labels.fieldPreparedByName}
                </Label>
                <Input
                  id="edit-prepared-by"
                  value={form.preparedByName}
                  onChange={(e) => set("preparedByName", e.target.value)}
                />
                <Input
                  aria-label={labels.fieldPreparedByPosition}
                  value={form.preparedByPosition}
                  onChange={(e) => set("preparedByPosition", e.target.value)}
                  placeholder={labels.fieldPreparedByPosition}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-checked-by">
                  {labels.fieldCheckedByName}
                </Label>
                <Input
                  id="edit-checked-by"
                  value={form.checkedByName}
                  onChange={(e) => set("checkedByName", e.target.value)}
                />
                <Input
                  aria-label={labels.fieldCheckedByPosition}
                  value={form.checkedByPosition}
                  onChange={(e) => set("checkedByPosition", e.target.value)}
                  placeholder={labels.fieldCheckedByPosition}
                />
              </div>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {isRtl ? "إلغاء" : "Cancel"}
          </Button>
          <Button onClick={() => void handleSave()} disabled={saving}>
            {saving
              ? isRtl
                ? "جارٍ الحفظ…"
                : "Saving…"
              : labels.editSave}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
