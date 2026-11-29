import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { DataTable } from "@/presentation/components/shared/DataTable";
import { Button } from "@/shared/ui/button";
import {
  Plus,
  Filter,
  Download,
  Pencil,
  Trash2,
  Eye,
} from "lucide-react";
import { useAppContext } from "@/presentation/providers/AppContext";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { useSpecifications } from "@/presentation/hooks/specifications/useSpecifications";
import { specificationsLabelsByLanguage } from "@/shared/i18n/domains/specifications";
import { container } from "@/infrastructure/di/container";
import type { Specification } from "@/domain/specification/model";

export default function SpecificationList() {
  const { language } = useAppContext();
  const isRtl = language === "ar";
  const labels = specificationsLabelsByLanguage[isRtl ? "ar" : "en"];
  const [, setLocation] = useLocation();

  // The list is read through the `SpecificationRepository` port, so this page
  // does not know whether it is talking to the mock store or the backend.
  const { specs, total, loading, error, reload } = useSpecifications();
  const [deleteTarget, setDeleteTarget] = useState<Specification | null>(null);
  const [viewTarget, setViewTarget] = useState<Specification | null>(null);

  /**
   * The record shown in the View dialog.
   *
   * The LIST rows carry no parameters — the list route returns headers only
   * — so the dialog fetches the DETAIL for the record it is showing. Without
   * this the parameters section would always read "No parameters".
   */
  const [viewDetail, setViewDetail] = useState<Specification | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  const openView = async (spec: Specification) => {
    setViewTarget(spec);
    setViewDetail(null);
    setViewLoading(true);
    const result = await container.specifications.get(spec.id);
    setViewLoading(false);
    if (result.ok) setViewDetail(result.value);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const result = await container.specifications.delete(deleteTarget.id);
    if (result.ok) {
      toast.success(labels.deletedSuccessfully.replace("{{code}}", deleteTarget.code));
      setDeleteTarget(null);
      // The row is gone server-side; refresh so the table reflects the store.
      await reload();
    } else {
      toast.error(labels.deleteFailed.replace("{{code}}", deleteTarget.code), {
        description: result.error.message,
      });
    }
  };

  // The LIST route returns headers only — the count comes from the wire's
  // `parameter_count`, not from `parameters.length` (which is empty on a
  // list row). The mock adapter derives the same count from the seeded
  // records, so both modes render the same number.
  const totalParameters = useMemo(
    () => specs.reduce((sum, s) => sum + (s.parameterCount ?? 0), 0),
    [specs],
  );
  const totalTests = useMemo(
    () => specs.reduce((sum, s) => sum + (s.tests?.length || 0), 0),
    [specs],
  );

  const columns = [
    {
      key: "code",
      header: labels.columnCode,
      render: (item: Specification) => (
        <span className="font-mono font-medium">{item.code}</span>
      ),
    },
    {
      key: "name",
      header: labels.columnName,
      render: (item: Specification) => (
        <span className="font-medium">{item.name}</span>
      ),
    },
    {
      key: "issuanceDate",
      header: labels.columnIssuanceDate,
      render: (item: Specification) => (
        <span className="text-xs font-mono text-muted-foreground">
          {item.issuanceDate || "—"}
        </span>
      ),
    },
    {
      key: "parameters",
      header: labels.columnParameters,
      render: (item: Specification) => {
        const count = item.parameterCount ?? 0;
        return <span className="text-xs font-medium">{count}</span>;
      },
    },
    {
      key: "tests",
      header: labels.columnTests,
      render: (item: Specification) => {
        const count = item.tests?.length || 0;
        return <span className="text-xs font-medium">{count}</span>;
      },
    },
    {
      key: "actions",
      header: labels.columnActions,
      render: (item: Specification) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => void openView(item)}
            title={labels.view}
          >
            <Eye className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-primary hover:bg-primary/10"
            onClick={() => setLocation(`/specifications/new?id=${encodeURIComponent(item.id)}`)}
            title={labels.edit}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-destructive hover:bg-destructive/10"
            onClick={() => setDeleteTarget(item)}
            title={labels.delete}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{labels.title}</h1>
          <p className="text-muted-foreground mt-1">{labels.subtitle}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link href="/specifications/new">
            <Button>
              <Plus className="mr-2 h-4 w-4" /> {labels.addSpecification}
            </Button>
          </Link>
          <Button variant="outline">
            <Filter className="mr-2 h-4 w-4" /> {labels.filter}
          </Button>
          <Button variant="outline">
            <Download className="mr-2 h-4 w-4" /> {labels.export}
          </Button>
        </div>
      </div>

      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {loading && (
        <p className="text-sm text-muted-foreground">{labels.loading}</p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-card p-4 rounded-xl border shadow-sm">
          <p className="text-sm text-muted-foreground">{labels.totalSpecs}</p>
          {/* The server's total, not `specs.length` — the list is fetched with
              the 200-row ceiling, so the two differ past that. */}
          <p className="text-2xl font-bold">{total}</p>
        </div>
        <div className="bg-card p-4 rounded-xl border shadow-sm">
          <p className="text-sm text-muted-foreground">
            {labels.totalParameters}
          </p>
          <p className="text-2xl font-bold">{totalParameters}</p>
        </div>
        <div className="bg-card p-4 rounded-xl border shadow-sm">
          <p className="text-sm text-muted-foreground">{labels.totalTests}</p>
          <p className="text-2xl font-bold">{totalTests}</p>
        </div>
      </div>

      <DataTable
        data={specs as Specification[]}
        columns={columns}
        searchKey="name"
        searchPlaceholder={labels.searchPlaceholder}
      />

      {/* View dialog */}
      <Dialog
        open={!!viewTarget}
        onOpenChange={(o) => {
          if (!o) {
            setViewTarget(null);
            setViewDetail(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{viewTarget?.name}</DialogTitle>
            <DialogDescription className="font-mono text-xs">
              {viewTarget?.code}
            </DialogDescription>
          </DialogHeader>
          {viewTarget && (
            <div className="space-y-4 text-sm">
              <div className="grid gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">
                    {labels.issuanceDate}
                  </p>
                  <p className="font-mono">{viewTarget.issuanceDate || "—"}</p>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase">
                  {labels.parametersCount.replace(
                    "{{count}}",
                    String(
                      viewDetail
                        ? viewDetail.parameters.length
                        : viewTarget.parameterCount ?? 0,
                    ),
                  )}
                </p>
                <div className="border rounded-md divide-y max-h-48 overflow-y-auto">
                  {viewLoading ? (
                    <p className="px-3 py-4 text-center text-muted-foreground italic">
                      {labels.loading}
                    </p>
                  ) : viewDetail?.parameters.length ? (
                    viewDetail.parameters.map((p) => (
                      <div
                        key={p.parameterId}
                        className="px-3 py-2 flex justify-between items-center"
                      >
                        <div>
                          <p className="font-medium">{p.name}</p>
                          <p className="text-[10px] font-mono text-muted-foreground">
                            {p.method} · {p.unit}
                          </p>
                        </div>
                        <span className="text-xs font-mono text-muted-foreground">
                          {p.limitRange ||
                            `${p.min ?? ""}${p.min || p.max ? " - " : ""}${p.max ?? ""}`.trim() ||
                            "—"}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="px-3 py-4 text-center text-muted-foreground italic">
                      {labels.noParameters}
                    </p>
                  )}
                </div>
              </div>

              {viewTarget.tests && viewTarget.tests.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase">
                    {labels.testsCount.replace(
                      "{{count}}",
                      String(viewTarget.tests.length),
                    )}
                  </p>
                  <div className="border rounded-md divide-y max-h-40 overflow-y-auto">
                    {viewTarget.tests.map((t) => (
                      <div
                        key={t.testId}
                        className="px-3 py-2 flex justify-between items-center"
                      >
                        <p className="font-medium">{t.testName}</p>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {t.testCode} · {t.methodType}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewTarget(null)}>
              {labels.close}
            </Button>
            <Button
              onClick={() => {
                if (!viewTarget) return;
                const id = viewTarget.id;
                setViewTarget(null);
                setLocation(`/specifications/new?id=${encodeURIComponent(id)}`);
              }}
            >
              <Pencil className="mr-2 h-4 w-4" />
              {labels.edit}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>{labels.confirmDelete}</DialogTitle>
            <DialogDescription>
              {labels.confirmDeleteBody.replace(
                "{{code}}",
                deleteTarget?.code ?? "",
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              {labels.cancel}
            </Button>
            <Button variant="destructive" onClick={handleDelete}>
              <Trash2 className="mr-2 h-4 w-4" />
              {labels.delete}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
