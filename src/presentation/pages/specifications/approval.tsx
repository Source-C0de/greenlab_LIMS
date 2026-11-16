
import { DataTable } from "@/presentation/components/shared/DataTable";
import { Button } from "@/shared/ui/button";
import { CheckCircle2, XCircle, Eye } from "lucide-react";
import { toast } from "sonner";
import { useAppContext } from "@/presentation/providers/AppContext";
import { useSpecifications } from "@/presentation/hooks/specifications/useSpecifications";
import { specificationsLabelsByLanguage } from "@/shared/i18n/domains/specifications";
import { container } from "@/infrastructure/di/container";
import type { Specification, SpecificationStatus } from "@/domain/specification/model";

export default function ApprovalQueue() {
  const { language } = useAppContext();
  const isRtl = language === 'ar';
  const labels = specificationsLabelsByLanguage[isRtl ? "ar" : "en"];

  // The pending set is a SERVER-side filter — the port's `status` query maps
  // to the backend's `status` param, so only pending rows come back.
  const { specs, loading, error, reload } = useSpecifications({
    status: "Pending",
  });

  /**
   * Approve or reject a pending specification.
   *
   * The backend's `SpecificationUpdate` accepts `status`, so a transition is
   * an ordinary `update` through the port — no dedicated endpoint exists.
   * The queue is reloaded afterwards so the row leaves the pending set.
   */
  const decide = async (
    spec: Specification,
    status: Extract<SpecificationStatus, "Approved" | "Rejected">,
  ): Promise<void> => {
    const result = await container.specifications.update(spec.id, { status });
    if (!result.ok) {
      toast.error(
        labels.decideFailed.replace("{{code}}", spec.code),
        { description: result.error.message },
      );
      return;
    }
    toast.success(
      (status === "Approved"
        ? labels.approvedSuccessfully
        : labels.rejectedSuccessfully
      ).replace("{{code}}", spec.code),
    );
    await reload();
  };

  const columns = [
    { key: "code", header: labels.columnCode },
    { key: "name", header: labels.columnName },
    { key: "productName", header: labels.columnProduct },
    {
      key: "createdAt",
      header: labels.columnDate,
      render: (item: Specification) => (
        <span className="text-xs font-mono text-muted-foreground">
          {item.createdAt ? item.createdAt.slice(0, 10) : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (item: Specification) => (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="text-green-600 hover:text-green-700 hover:bg-green-50"
            onClick={() => void decide(item, "Approved")}
          >
            <CheckCircle2 className="mr-1 h-4 w-4" /> {labels.approve}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-red-600 hover:text-red-700 hover:bg-red-50"
            onClick={() => void decide(item, "Rejected")}
          >
            <XCircle className="mr-1 h-4 w-4" /> {labels.reject}
          </Button>
          <Button variant="ghost" size="sm">
            <Eye className="h-4 w-4" />
          </Button>
        </div>
      )
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">
          {labels.approvalTitle}
        </h1>
        <p className="text-muted-foreground mt-1">
          {labels.approvalSubtitle}
        </p>
      </div>

      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {loading && (
        <p className="text-sm text-muted-foreground">{labels.loading}</p>
      )}

      <DataTable
        data={specs as Specification[]}
        columns={columns}
        searchKey="name"
        searchPlaceholder={labels.approvalSearchPlaceholder}
      />
    </div>
  );
}
