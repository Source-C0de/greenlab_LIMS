// =========================================================================
// EditTestParameterDialog — edit ONE row of a test's parameter list.
//
// WHAT THIS EDITS
// ---------------
// ONE parameter row: its measured VALUE and pass/fail STATUS, and — for a
// holder of `tests.specification.write` — its SPECIFICATION too: the limit
// (min / max / target / limit type), the unit, the MU and the reference.
//
// WHY ONE ROW AND NOT THE WHOLE TEST
// -----------------------------------
// The test list table renders one row per PARAMETER (TestTable flattens
// every test's parameters), so the Edit action on a row naturally edits
// that row. Editing the whole test would mean editing a value that is not
// on screen — the operator would have to hunt for it in a different form.
//
// ── WHO MAY SAVE WHAT ─────────────────────────────────────────────────────
// Two permissions, two capabilities (ADR 0011 — capabilities, not roles):
//
//   `tests.specification.write` — the laboratory HIERARCHY (admin, lab
//       manager, and any custom role an admin grants it to). May change the
//       limit, the unit, the MU, the reference AND the result.
//   `tests.write` — the ANALYST. May change the result and its pass/fail
//       status, and nothing else.
//
// A holder of the first implicitly gets the second: the hierarchy corrects
// a wrong reading too, and making them hold two keys to fix one value would
// be a trap.
//
// The SERVER enforces the same split: `PATCH /tests/{id}/parameters/{id}`
// is guarded by `tests.specification.write` ALONE — deliberately not
// ANY-of with `tests.write`, which would let an analyst through to change
// the limit. The analyst path stays on `PATCH /tests/{id}`.
//
// ── WHY THE HIERARCHY PATH WRITES PER-ROW ─────────────────────────────────
// The analyst path ships the WHOLE parameter array (`update()`), so two
// operators editing different rows of the same test can overwrite each
// other. The per-row endpoint sends ONLY the fields the operator changed,
// so an untouched field is absent and stays untouched. The hierarchy path
// uses it for exactly that reason; the analyst path is left as it was
// because narrowing it would need analysts to hold the new key, which would
// dissolve the boundary this permission exists to draw.
//
// ── ABSENT ≠ NULL ─────────────────────────────────────────────────────────
// The per-row patch distinguishes a field that was NOT SENT (left alone)
// from one sent as null (cleared). The dialog therefore builds the patch by
// COMPARING against the row it opened with, never by dumping the whole form:
// dumping it would clear every field the operator did not touch.
// =========================================================================

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { container } from "@/infrastructure/di/container";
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
import { SPEC_PARAMETER_LIMIT_TYPES } from "@/domain/specification/model";
import type {
  ParameterStatus,
  ParameterValue,
  Test,
} from "@/domain/sample/model";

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

/**
 * The form's fields.
 *
 * Everything is a STRING: an `<input>` holds text, and a numeric field the
 * operator is mid-way through typing ("7." ) must not be coerced on every
 * keystroke. The conversion happens once, at save.
 */
interface EditForm {
  value: string;
  status: ParameterStatus;
  min: string;
  max: string;
  target: string;
  limitType: string;
  unit: string;
  mu: string;
  reference: string;
}

/** The three statuses a parameter can carry. */
const STATUSES: readonly ParameterStatus[] = ["pending", "pass", "fail"];

/** `null`/`undefined` → `""`, so a controlled input never flips to
 *  uncontrolled on a row whose field was never set. */
const text = (v: string | number | null | undefined): string =>
  v == null ? "" : String(v);

/**
 * A numeric input's text → the number it represents, or `null`.
 *
 * An EMPTY field is `null` — the limit genuinely has no bound — and so is
 * text that is not a number. The caller compares the RESULT against the
 * stored value, so an untouched field never reaches the patch either way.
 */
function parseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/** The stored target, as text — it may legitimately be `"Absent"`. */
const targetText = (p: ParameterValue): string => text(p.target);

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
   * The hierarchy capability — the SPECIFICATION fields.
   */
  const canWriteSpec = permissions.has("tests.specification.write");

  /**
   * The result capability. A spec holder gets it implicitly (see the header).
   */
  const canWriteResult = canWriteSpec || permissions.has("tests.write");

  /**
   * Whether the server has ACTUALLY denied BOTH capabilities.
   *
   * `isResolved` is false while the permission read is pending (and in mock
   * mode, where the local seed decides instead). A pending read is not a
   * denial, so the notice appears only once the answer is settled.
   */
  const permissionDenied =
    permissions.isResolved && !canWriteSpec && !canWriteResult;

  /**
   * Re-seed the form whenever a DIFFERENT parameter is opened.
   *
   * Keyed on the RECORD, never on the form state — a keystroke must never
   * wipe the field the operator is typing in.
   */
  useEffect(() => {
    if (parameter) {
      setForm({
        value: text(parameter.value),
        status: parameter.status,
        min: text(parameter.min),
        max: text(parameter.max),
        target: targetText(parameter),
        limitType: parameter.limitType ?? "",
        unit: text(parameter.unit),
        mu: text(parameter.mu),
        reference: text(parameter.reference),
      });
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
    if (!canWriteResult) {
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
      const result = canWriteSpec
        ? await saveSpecRow(test, parameter, form)
        : await saveResultRow(test, parameter, form);

      if (!result.ok) {
        // The failure branch carries the BACKEND's own message: the usual
        // causes are a 403 (role), a 422 (validation) or a 404, and the
        // operator needs to know which one it was.
        const message = describeRepositoryError(result.error, isRtl ? "ar" : "en");
        setError(message);
        toast.error(message);
        return;
      }

      // ONE success toast, and only AFTER the write was confirmed. It lives
      // here — in the component that owns the write — rather than in the
      // page, which cannot tell a saved row from an unsaved one.
      toast.success(isRtl ? "تم حفظ النتيجة" : "Result saved", {
        description: collapseDoubledName(parameter.name),
      });

      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  /**
   * The HIERARCHY path — one row, only the fields that actually changed.
   *
   * A field whose parsed value equals what the row already holds is
   * OMITTED, because the server treats an absent field as "leave it alone"
   * and a null as "clear it". Dumping the whole form would therefore clear
   * every field the operator did not touch — and would also re-introduce
   * the lost-update hazard the per-row endpoint exists to remove.
   */
  async function saveSpecRow(test: Test, parameter: ParameterValue, form: EditForm) {
    const patch: Partial<ParameterValue> = {};

    const nextValue = form.value.trim();
    if (nextValue !== text(parameter.value)) patch.value = nextValue;
    if (form.status !== parameter.status) patch.status = form.status;

    const nextMin = parseNumber(form.min);
    if (nextMin !== (parameter.min ?? null)) patch.min = nextMin;
    const nextMax = parseNumber(form.max);
    if (nextMax !== (parameter.max ?? null)) patch.max = nextMax;

    // `target` is numeric for Range / Max Only / Min Only and TEXTUAL for
    // Pass / Fail, Text and Not Detected ("Absent"). A numeric reading keeps
    // its number; anything else stays a string.
    const nextTarget = form.target.trim();
    if (nextTarget !== targetText(parameter)) {
      const asNumber = parseNumber(nextTarget);
      patch.target = asNumber === null ? nextTarget || null : asNumber;
    }

    if (form.limitType !== (parameter.limitType ?? "")) {
      patch.limitType = form.limitType || undefined;
    }

    const nextUnit = form.unit.trim();
    if (nextUnit !== text(parameter.unit)) patch.unit = nextUnit;
    const nextMu = form.mu.trim();
    if (nextMu !== text(parameter.mu)) patch.mu = nextMu || undefined;
    const nextReference = form.reference.trim();
    if (nextReference !== text(parameter.reference)) {
      patch.reference = nextReference || undefined;
    }

    return container.sampleTests.updateParameter(test.id, parameter.id, patch);
  }

  /**
   * The ANALYST path — unchanged, and still the whole array.
   *
   * Narrowing this to a per-row write would need analysts to hold
   * `tests.specification.write`, which is precisely the boundary being
   * drawn. It is left as it was on purpose.
   */
  async function saveResultRow(test: Test, parameter: ParameterValue, form: EditForm) {
    const nextParameters = test.parameters.map((p) =>
      p.id === parameter.id
        ? { ...p, value: form.value.trim(), status: form.status }
        : p,
    );
    return container.sampleTests.update(test.id, { parameters: nextParameters });
  }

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
            {isRtl ? "تعديل المعامل" : "Edit parameter"}
          </DialogTitle>
          <DialogDescription>
            {isRtl
              ? `تعديل القيمة والحالة للمعامل «${parameter?.name ?? ""}»`
              : `Edit the value and status for “${parameter?.name ?? ""}”.`}
          </DialogDescription>
        </DialogHeader>

        {form && parameter && (
          // Direction pinned to the app language — without it, the value
          // input inherits `<html dir="rtl">` and typing English inserts
          // right-to-left.
          <div className="space-y-4" dir={isRtl ? "rtl" : "ltr"}>
            {/* --- the SPECIFICATION: editable for the hierarchy, read-only
                context for an analyst --- */}
            <div className="rounded-md border bg-muted/30 p-3 text-sm space-y-3">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                {isRtl ? "حدود المعامل" : "Parameter specification"}
              </div>

              {canWriteSpec ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-parameter-limit-type">
                        {isRtl ? "نوع الحد" : "Limit type"}
                      </Label>
                      <Select
                        value={form.limitType}
                        onValueChange={(v) => set("limitType", v)}
                      >
                        <SelectTrigger id="edit-parameter-limit-type">
                          <SelectValue
                            placeholder={isRtl ? "نوع الحد" : "Limit type"}
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {SPEC_PARAMETER_LIMIT_TYPES.map((t) => (
                            <SelectItem key={t} value={t}>
                              {t}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="edit-parameter-target">
                        {isRtl ? "القيمة المستهدفة" : "Target"}
                      </Label>
                      <Input
                        id="edit-parameter-target"
                        value={form.target}
                        onChange={(e) => set("target", e.target.value)}
                        placeholder={isRtl ? "مثال: غائب" : "e.g. Absent"}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-parameter-min">
                        {isRtl ? "الحد الأدنى" : "Min"}
                      </Label>
                      <Input
                        id="edit-parameter-min"
                        inputMode="decimal"
                        value={form.min}
                        onChange={(e) => set("min", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-parameter-max">
                        {isRtl ? "الحد الأقصى" : "Max"}
                      </Label>
                      <Input
                        id="edit-parameter-max"
                        inputMode="decimal"
                        value={form.max}
                        onChange={(e) => set("max", e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-parameter-unit">
                        {isRtl ? "الوحدة" : "Unit"}
                      </Label>
                      <Input
                        id="edit-parameter-unit"
                        value={form.unit}
                        onChange={(e) => set("unit", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-parameter-mu">
                        {isRtl ? "عدم اليقين (MU)" : "MU"}
                      </Label>
                      <Input
                        id="edit-parameter-mu"
                        value={form.mu}
                        onChange={(e) => set("mu", e.target.value)}
                        placeholder="±0.05"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="edit-parameter-reference">
                      {isRtl ? "المرجع" : "Reference"}
                    </Label>
                    <Input
                      id="edit-parameter-reference"
                      value={form.reference}
                      onChange={(e) => set("reference", e.target.value)}
                    />
                  </div>
                </>
              ) : (
                // The analyst sees the specification as CONTEXT, exactly as
                // before. It is not theirs to change, and rendering disabled
                // inputs would suggest it is.
                <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span>
                    <span className="text-muted-foreground">
                      {isRtl ? "الحد:" : "Limit:"}
                    </span>{" "}
                    <span className="font-mono">{limitText(parameter)}</span>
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
              )}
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

/** The limit, rendered for the read-only context block. */
function limitText(parameter: ParameterValue): string {
  if (parameter.min != null && parameter.max != null) {
    return `${parameter.min} – ${parameter.max}${
      parameter.unit ? ` ${parameter.unit}` : ""
    }`;
  }
  if (parameter.min != null) {
    return `≥ ${parameter.min}${parameter.unit ? ` ${parameter.unit}` : ""}`;
  }
  if (parameter.max != null) {
    return `≤ ${parameter.max}${parameter.unit ? ` ${parameter.unit}` : ""}`;
  }
  return "—";
}
