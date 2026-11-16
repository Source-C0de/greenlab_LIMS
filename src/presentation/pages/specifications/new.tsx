import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription
} from "@/shared/ui/card";
import { ArrowLeft } from "lucide-react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { toast } from "sonner";
import { container } from "@/infrastructure/di/container";
import { specificationsLabelsByLanguage } from "@/shared/i18n/domains/specifications";

/** The blank form's default code — replaced by the server on create. */
function suggestCode(): string {
  return `SPEC-${Math.floor(Math.random() * 10000)
    .toString()
    .padStart(4, "0")}`;
}

export default function NewSpecification() {
  const [, setLocation] = useLocation();
  const { language } = useAppContext();
  const isRtl = language === 'ar';
  const labels = specificationsLabelsByLanguage[isRtl ? "ar" : "en"];

  // Edit-mode support: read optional `?id=...` query param. The id IS the
  // specification's CODE — the backend's public identity.
  const search = typeof window !== "undefined" ? window.location.search : "";
  const editId = useMemo(() => {
    const params = new URLSearchParams(search);
    return params.get("id");
  }, [search]);

  const [formData, setFormData] = useState(() => ({
    code: suggestCode(),
    name: "",
    issuanceDate: new Date().toISOString().split("T")[0],
  }));

  // True once the record behind `?id=` has loaded. The code input is disabled
  // in edit mode because the code IS the identity — the backend's update
  // schema has no `code` field, so it cannot change after create.
  const [editingSpec, setEditingSpec] = useState<{
    id: string;
    code: string;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  /**
   * EDIT MODE IS DECIDED BY THE `?id=` PARAMETER, NOT BY THE LOADED RECORD.
   *
   * If the load FAILED (a stale edit link, a record deleted in another tab),
   * `editingSpec` is still `null` — and treating that as "create mode" would
   * silently turn the user's rename into a brand-new specification with a
   * random code, while showing them a success toast. The `?id=` param says
   * what the user ASKED for; the load says whether it worked.
   */
  const isEditing = editId !== null;

  /**
   * Saving is only possible once the form's basis is known:
   *   - create mode: always
   *   - edit mode: only after the record has loaded
   * A failed load disables Save rather than falling back to a create.
   */
  const canSave = !loadError && (!isEditing || editingSpec !== null);

  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    void (async () => {
      const result = await container.specifications.get(editId);
      if (cancelled) return;
      if (result.ok) {
        setEditingSpec({ id: result.value.id, code: result.value.code });
        setFormData({
          code: result.value.code,
          name: result.value.name,
          issuanceDate:
            result.value.issuanceDate || new Date().toISOString().split("T")[0],
        });
      } else {
        setLoadError(result.error.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editId]);

  const handleSave = async () => {
    if (!canSave) return;
    if (!formData.name || !formData.issuanceDate) {
      toast.error(labels.fillRequiredFields);
      return;
    }

    const result = editingSpec
      ? await container.specifications.update(editingSpec.id, {
          name: formData.name,
          issuanceDate: formData.issuanceDate,
          // `category` is deliberately OMITTED: the mock adapter preserves
          // the record's existing category when the patch omits it. Sending
          // an empty string here would silently wipe it on every edit. The
          // HTTP adapter never sends it — the backend has no such column.
        })
      : await container.specifications.create({
          code: formData.code,
          name: formData.name,
          productName: formData.name,
          status: "Draft",
          issuanceDate: formData.issuanceDate,
        });

    if (result.ok) {
      toast.success(
        editingSpec
          ? labels.updatedSuccessfully.replace("{{code}}", formData.code)
          : labels.savedSuccessfully.replace("{{code}}", formData.code),
      );
      setLocation("/specifications");
    } else {
      toast.error(labels.saveFailed.replace("{{code}}", formData.code), {
        description: result.error.message,
      });
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/specifications")}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            {isEditing
              ? labels.editTitle.replace("{{code}}", formData.code)
              : labels.addTitle}
          </h1>
          <p className="text-muted-foreground">
            {isEditing ? labels.editSubtitle : labels.addSubtitle}
          </p>
        </div>
      </div>

      {loadError && (
        <p className="text-sm text-destructive" role="alert">
          {labels.loadFailed}: {loadError}
        </p>
      )}

      <Card className="lg:col-span-3 border-primary/10 shadow-sm overflow-hidden">
        <CardHeader className="bg-primary/5 border-b py-4">
          <CardTitle className="text-lg">{labels.basicInformation}</CardTitle>
          <CardDescription>{labels.basicInformationHelp}</CardDescription>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="space-y-2">
              <Label htmlFor="spec-code">{labels.fieldCode}</Label>
              <Input
                id="spec-code"
                value={formData.code}
                // The code is the identity — it is fixed in edit mode, even
                // while the record is still loading or the load failed.
                disabled={isEditing}
                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                className={!isEditing ? "bg-muted font-mono" : "font-mono"}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="spec-name">{labels.fieldName} <span className="text-destructive">*</span></Label>
              <Input
                id="spec-name"
                placeholder={labels.namePlaceholder}
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="spec-issuance-date">{labels.fieldIssuanceDate} <span className="text-destructive">*</span></Label>
              <Input
                id="spec-issuance-date"
                type="date"
                value={formData.issuanceDate}
                onChange={(e) => setFormData({ ...formData, issuanceDate: e.target.value })}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-dashed border-2 bg-muted/20">
        <CardContent className="py-6 text-sm text-muted-foreground">
          <div className="space-y-1">
            <p className="font-medium text-foreground">
              {labels.parametersAndTestsTitle}
            </p>
            <p>{labels.parametersAndTestsBody}</p>
          </div>
        </CardContent>
      </Card>

      <div className="fixed bottom-0 right-0 left-0 md:left-64 bg-background border-t p-4 z-40 flex justify-end gap-3 shadow-lg">
        <Button variant="outline" onClick={() => setLocation("/specifications")}>
          {labels.cancel}
        </Button>
        <Button onClick={handleSave} className="bg-primary" disabled={!canSave}>
          {labels.save}
        </Button>
      </div>
    </div>
  );
}
