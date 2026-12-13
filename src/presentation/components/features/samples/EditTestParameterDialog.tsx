// =========================================================================
// EditTestParameterDialog — record a PARAMETER's result on a sample's test.
//
// WHAT THIS EDITS
// ---------------
// ONE row of a test's parameter list: the measured VALUE and the pass/fail
// STATUS of that one parameter. It is not the whole test.
//
// WHY ONE ROW AND NOT THE WHOLE TEST
// -----------------------------------
// The test list table renders one row per PARAMETER (TestTable flattens
// every test's parameters), so the Edit action on a row naturally edits
// that row. Editing the whole test would mean editing a value that is not
// on screen — the operator would have to hunt for it in a different form.
//
// ── WHAT THE BACKEND CAN AND CANNOT STORE ─────────────────────────────────
// The backend's `tests` table has NO parameters column
// (`app/domains/tests/models.py:11-44`) and its `TestUpdate` schema accepts
// only the six scalar fields (name, method, result_value, result_unit,
// specification, passed) — `app/domains/tests/schemas.py:17-23`. So in API
// mode the value is ACCEPTED by the request and DROPPED by the server.
//
// That is why the success message differs by mode. A plain "Saved" toast on
// a write the server discarded is exactly the kind of lie this repo's
// comments keep warning about, so in API mode the message says plainly that
// the server does not yet store per-parameter results. In mock mode the
// mock store holds the full domain `Test` including its `parameters[]`, so
// the value genuinely persists — and the message says "Saved".
//
// The EDITABLE CONTEXT (limit, unit, MU, reference) is shown READ-ONLY: it
// is the test's SPECIFICATION, not the analyst's result, and the backend
// has no column for it either.
//
// ── WHO MAY SAVE ─────────────────────────────────────────────────────────
// The button is gated on `tests.write` (a capability, not a role — ADR
// 0011), and the handler re-checks it before the write: defence in depth,
// matching `AddTestFromQuotationDialog`.
//
// NOTE: the backend enforces test writes by ROLE, not by this permission —
// `PATCH /tests/{id}` requires `admin` or `analyst`
// (`app/domains/tests/service_result.py:46`). A `lab_manager` therefore
// sees the Edit button and the save comes back 403. The refusal is surfaced
// with the backend's own message rather than hidden.
// =========================================================================

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { container } from "@/infrastructure/di/container";
import { isApiEnabled } from "@/infrastructure/api/api";
import { describeRepositoryError } from "@/infrastructure/api/errors";
import { collapseDoubledName } from "@/shared/lib/doubled-name";
import { usePermissions } from "@/presentation/hooks/usePermissions";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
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
import type { ParameterStatus, ParameterValue, Test } from "@/domain/sample/model";

interface EditTestParameterDialogProps {
  /** Whether the dialog is open. */
  isOpen: boolean;
  /** Called when the dialog closes, for any reason. */
  onClose: () => void;
  /** The test that owns the parameter being edited. */
  test: Test | null;
  /** The parameter row being edited. */
  parameter: ParameterValue | null;
  /** Called after a successful save, so the page can re-read the list. */
  onSaved: () => void;
  isRtl: boolean;
}

/** The editable fields — the measured value and its pass/fail status. */
interface EditForm {
  value: string;
  status: ParameterStatus;
}

/** The three statuses a parameter can carry. */
const STATUSES: readonly ParameterStatus[] = ["pending", "pass", "fail"];

export function EditTestParameterDialog({
  isOpen,
  onClose,
  test,
  parameter,
  onSaved,
  isRtl,
}: EditTestParameterDialogProps) {
  const [form, setForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const permissions = usePermissions();

  /**
   * Whether the server has ACTUALLY denied the permission.
   *
   * `isResolved` is false while the permission read is pending (and in mock
   * mode, where the local seed decides instead). A pending read is not a
   * denial, so the notice appears only once the answer is settled.
   */
  const permissionDenied =
    permissions.isResolved && !permissions.has("tests.write");

  /**
   * Re-seed the form whenever a DIFFERENT parameter is opened.
   *
   * Keyed on the RECORD, never on the form state — a keystroke must never
   * wipe the field the operator is typing in.
   */
  useEffect(() => {
    if (parameter) {
      setForm({ value: parameter.value ?? "", status: parameter.status });
      setError(null);
    }
  }, [parameter]);

  const set = <K extends keyof EditForm>(key: K, value: EditForm[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
  };

  const handleSave = async () => {
    if (!test || !parameter || !form) return;

    // Defence in depth: the button is already disabled for a denied role,
    // but the action is refused here too if it is somehow invoked.
    if (!permissions.has("tests.write")) {
      const message = isRtl
        ? "ليس لديك إذن لتعديل نتائج الاختبار"
        : "You do not have permission to edit test results";
      setError(message);
      toast.error(message);
      return;
    }

    if (saving) return;
    setSaving(true);
    setError(null);

    try {
      // The write carries the WHOLE parameter array with the edited row
      // replaced — the port's `update()` patches the test, so the array it
      // receives is the array that lands.
      const nextParameters = test.parameters.map((p) =>
        p.id === parameter.id
          ? { ...p, value: form.value.trim(), status: form.status }
          : p,
      );

      const result = await container.sampleTests.update(test.id, {
        parameters: nextParameters,
      });

      if (!result.ok) {
        // The failure branch carries the BACKEND's own message: the usual
        // causes are a 403 (role), a 422 (validation) or a 404, and the
        // operator needs to know which one it was.
        const message = describeRepositoryError(result.error, isRtl ? "ar" : "en");
        setError(message);
        toast.error(message);
        return;
      }

      if (isApiEnabled()) {
        // HONEST SUCCESS: the server accepted the request but does not
        // store per-parameter results, so the value will NOT come back on
        // the next read. Saying "Saved" here would be a lie.
        toast.success(
          isRtl ? "تم تسجيل القيمة لهذه الجلسة" : "Value recorded for this session",
          {
            description: isRtl
              ? "الخادم لا يحفظ نتائج المعاملات بعد، لذا يجب إدخال القيمة مرة أخرى عند إعادة التحميل."
              : "The server does not store per-parameter results yet, so the value must be re-entered after a reload.",
          },
        );
      } else {
        toast.success(isRtl ? "تم حفظ النتيجة" : "Result saved", {
          description: collapseDoubledName(parameter.name),
        });
      }

      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  /** The limit, rendered for the read-only context block. */
  const limitText = (() => {
    if (!parameter) return "—";
    if (parameter.min != null && parameter.max != null) {
      return `${parameter.min} – ${parameter.max}${parameter.unit ? ` ${parameter.unit}` : ""}`;
    }
    if (parameter.min != null) {
      return `≥ ${parameter.min}${parameter.unit ? ` ${parameter.unit}` : ""}`;
    }
    if (parameter.max != null) {
      return `≤ ${parameter.max}${parameter.unit ? ` ${parameter.unit}` : ""}`;
    }
    return "—";
  })();

  return (
    <Dialog
      open={isOpen && form !== null && parameter !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-primary" />
            {isRtl ? "تعديل نتيجة المعامل" : "Edit parameter result"}
          </DialogTitle>
          <DialogDescription>
            {isRtl
              ? `تسجيل القيمة والحالة للمعامل «${parameter?.name ?? ""}»`
              : `Record the value and status for “${parameter?.name ?? ""}”.`}
          </DialogDescription>
        </DialogHeader>

        {form && parameter && (
          // Direction pinned to the app language — without it, the value
          // input inherits `<html dir="rtl">` and typing English inserts
          // right-to-left.
          <div className="space-y-4" dir={isRtl ? "rtl" : "ltr"}>
            {/* The specification, read-only. It is context for the
                operator, not something the analyst changes here. */}
            <div className="rounded-md border bg-muted/30 p-3 text-sm">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {isRtl ? "حدود المعامل" : "Parameter specification"}
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span>
                  <span className="text-muted-foreground">
                    {isRtl ? "الحد:" : "Limit:"}
                  </span>{" "}
                  <span className="font-mono">{limitText}</span>
                </span>
                {parameter.unit && (
                  <span>
                    <span className="text-muted-foreground">
                      {isRtl ? "الوحدة:" : "Unit:"}
                    </span>{" "}
                    <span className="font-mono">{parameter.unit}</span>
                  </span>
                )}
                {parameter.mu && (
                  <span>
                    <span className="text-muted-foreground">
                      {isRtl ? "MU:" : "MU:"}
                    </span>{" "}
                    <span className="font-mono">{parameter.mu}</span>
                  </span>
                )}
                {parameter.reference && (
                  <span>
                    <span className="text-muted-foreground">
                      {isRtl ? "المرجع:" : "Reference:"}
                    </span>{" "}
                    <span className="font-mono">{parameter.reference}</span>
                  </span>
                )}
              </div>
            </div>

            {/* --- the editable value --- */}
            <div className="space-y-2">
              <Label htmlFor="edit-parameter-value">
                {isRtl ? "القيمة المقاسة" : "Measured value"}
              </Label>
              <Input
                id="edit-parameter-value"
                value={form.value}
                onChange={(e) => set("value", e.target.value)}
                placeholder={isRtl ? "أدخل القيمة" : "Enter the result"}
                autoFocus
              />
            </div>

            {/* --- the editable status --- */}
            <div className="space-y-2">
              <Label htmlFor="edit-parameter-status">
                {isRtl ? "الحالة" : "Status"}
              </Label>
              <Select
                value={form.status}
                onValueChange={(v) => set("status", v as ParameterStatus)}
              >
                <SelectTrigger id="edit-parameter-status">
                  <SelectValue placeholder={isRtl ? "الحالة" : "Status"} />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s === "pending"
                        ? isRtl
                          ? "قيد الانتظار"
                          : "Pending"
                        : s === "pass"
                          ? isRtl
                            ? "مقبول"
                            : "Pass"
                          : isRtl
                            ? "مرفوض"
                            : "Fail"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* A denied permission, stated plainly. The Save button is
                disabled below for exactly this reason, so the reason has to
                be on screen — a disabled button with no explanation is a
                dead end. */}
            {permissionDenied && (
              <p className="text-sm text-destructive" role="status">
                {isRtl
                  ? "ليس لديك إذن لتعديل نتائج الاختبار. يرجى الاتصال بالمسؤول."
                  : "You do not have permission to edit test results. Please contact an administrator."}
              </p>
            )}

            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {isRtl ? "إلغاء" : "Cancel"}
          </Button>
          <Button
            onClick={() => void handleSave()}
            disabled={saving || permissionDenied}
          >
            {saving
              ? isRtl
                ? "جارٍ الحفظ…"
                : "Saving…"
              : isRtl
                ? "حفظ"
                : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
