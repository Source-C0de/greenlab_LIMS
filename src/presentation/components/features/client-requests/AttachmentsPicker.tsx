// =========================================================================
// AttachmentsPicker — attach files (PDF / docs / images) to a request.
// =========================================================================
// The picked files are held in memory until the request is saved; the save
// then uploads every one of them in a SINGLE multipart request, and the
// backend stores the bytes in MinIO (or on local disk).
//
// Drop a file onto the zone or click it to open the file browser. Files are
// validated on type and size before being accepted, and duplicates (same
// name + size) are rejected.

import { useRef, useState } from "react";
import {
  Download,
  Eye,
  File as FileIcon,
  FileImage,
  FileText,
  Paperclip,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/shared/lib/utils";
import { formatFileSize } from "@/shared/lib/file-size";
import { Button } from "@/shared/ui/button";
import { container } from "@/infrastructure/di/container";
import type { Language } from "@/shared/lib/types";
import { formatDate } from "@/shared/lib/date-format";
import type {
  AttachmentContent,
  AttachmentDraft,
  WorkOrderAttachment,
} from "@/domain/workOrder/model";
import {
  AttachmentPreviewDialog,
  previewKindFor,
} from "@/presentation/components/features/client-requests/AttachmentPreviewDialog";

/** Max size of a single attachment, in bytes (10 MB). */
const MAX_FILE_SIZE = 10 * 1024 * 1024;

/**
 * Accepted file extensions. The `accept` attribute uses these, and the drop
 * handler rejects anything not in this list.
 */
const ACCEPTED_EXTENSIONS = [
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "txt",
  "csv",
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
] as const;

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp"]);

/** The `accept` attribute for the hidden file input. */
const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(",");

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

function iconForFile(name: string) {
  if (IMAGE_EXTENSIONS.has(extensionOf(name))) return FileImage;
  if (extensionOf(name) === "pdf" || extensionOf(name) === "txt") return FileText;
  return FileIcon;
}

interface AttachmentsPickerProps {
  files: AttachmentDraft[];
  onChange: (next: AttachmentDraft[]) => void;
  labels: {
    dropHere: string;
    formats: string;
    browse: string;
    remove: string;
    count: string;
    empty: string;
    tooLarge: string;
    badType: string;
    duplicate: string;
  };
}

export function AttachmentsPicker({
  files,
  onChange,
  labels,
}: AttachmentsPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const acceptFiles = (incoming: FileList | File[]) => {
    const accepted: AttachmentDraft[] = [];

    for (const file of Array.from(incoming)) {
      const ext = extensionOf(file.name);
      if (!ACCEPTED_EXTENSIONS.includes(ext as (typeof ACCEPTED_EXTENSIONS)[number])) {
        toast.error(`${labels.badType}: ${file.name}`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE) {
        toast.error(`${labels.tooLarge}: ${file.name}`);
        continue;
      }
      const isDuplicate = files.some(
        (f) => f.name === file.name && f.size === file.size,
      );
      if (isDuplicate) {
        toast.error(`${labels.duplicate}: ${file.name}`);
        continue;
      }
      // The `File` itself is kept — the bytes have to survive until the
      // request is saved, because the upload is one multipart request
      // carrying every picked file.
      accepted.push({
        name: file.name,
        size: file.size,
        contentType: file.type || null,
        file,
      });
    }

    if (accepted.length > 0) {
      onChange([...files, ...accepted]);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      acceptFiles(e.dataTransfer.files);
    }
  };

  const handleBrowse = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) {
      acceptFiles(e.target.files);
    }
    // Reset so re-picking the same file still fires a change event.
    e.target.value = "";
  };

  const removeAt = (index: number) => {
    onChange(files.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-3">
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors",
          isDragging
            ? "border-primary bg-primary/5"
            : "border-muted-foreground/40 bg-muted/20 hover:bg-muted/40",
        )}
      >
        <UploadCloud
          className={cn(
            "h-8 w-8",
            isDragging ? "text-primary" : "text-muted-foreground opacity-50",
          )}
        />
        <div className="text-sm font-medium">{labels.dropHere}</div>
        <div className="text-xs text-muted-foreground">{labels.formats}</div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1"
          onClick={(e) => {
            e.stopPropagation();
            inputRef.current?.click();
          }}
        >
          <Paperclip className="h-3.5 w-3.5 me-1" />
          {labels.browse}
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          onChange={handleBrowse}
          className="hidden"
        />
      </div>

      {files.length > 0 && (
        <ul className="divide-y rounded-md border bg-card">
          {files.map((f, idx) => {
            const Icon = iconForFile(f.name);
            return (
              <li
                key={`${f.name}-${idx}`}
                className="flex items-center gap-3 px-3 py-2"
              >
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{f.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {formatFileSize(f.size)}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => removeAt(idx)}
                  title={labels.remove}
                  aria-label={`${labels.remove}: ${f.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="text-xs text-muted-foreground">
        {files.length > 0 ? labels.count : labels.empty}
      </div>
    </div>
  );
}

interface AttachmentsListProps {
  workOrderId: string;
  attachments: WorkOrderAttachment[];
  /** The active language — the attachment date is rendered in it. */
  language: Language;
  labels: {
    empty: string;
    download: string;
    downloadFailed: string;
    view: string;
    viewFailed: string;
    previewUnsupported: string;
    previewLoading: string;
    previewClose: string;
    previewSize: string;
  };
}

/**
 * Read-only rendering of saved attachments (used on the request detail page).
 *
 * The download button goes through the repository port rather than a plain
 * `<a href>`: the content endpoint is Bearer-authenticated, so a bare link
 * would arrive without the `Authorization` header and come back 401. The
 * same applies to the View button — it fetches the bytes and shows them in a
 * dialog.
 */
export function AttachmentsList({
  workOrderId,
  attachments,
  language,
  labels,
}: AttachmentsListProps) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<WorkOrderAttachment | null>(
    null,
  );
  const [previewContent, setPreviewContent] =
    useState<AttachmentContent | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const handleDownload = async (attachment: WorkOrderAttachment) => {
    // One download per attachment at a time — clicking the same row twice
    // would fire two requests for the same bytes.
    if (downloadingId === attachment.id) return;
    setDownloadingId(attachment.id);
    try {
      const result = await container.workOrders.downloadAttachment(
        workOrderId,
        attachment.id,
      );
      if (!result.ok) {
        toast.error(labels.downloadFailed);
        return;
      }
      const url = result.value;
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // The object URL is revoked on the next tick — revoking it synchronously
      // cancels the download in some browsers.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error(labels.downloadFailed);
    } finally {
      setDownloadingId(null);
    }
  };

  /**
   * Open the preview dialog for an attachment.
   *
   * A type the browser cannot render inline is reported without fetching the
   * bytes at all — downloading a `.docx` only to say "cannot preview this"
   * would waste the user's bandwidth.
   */
  const openPreview = async (attachment: WorkOrderAttachment) => {
    setPreviewing(attachment);
    setPreviewContent(null);
    setPreviewError(null);

    if (
      previewKindFor(attachment.contentType, attachment.name) === "unsupported"
    ) {
      setPreviewLoading(false);
      return;
    }

    setPreviewLoading(true);
    try {
      const result = await container.workOrders.previewAttachment(
        workOrderId,
        attachment.id,
      );
      if (result.ok) {
        setPreviewContent(result.value);
      } else {
        setPreviewError(result.error.message || labels.viewFailed);
      }
    } catch {
      setPreviewError(labels.viewFailed);
    } finally {
      setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    setPreviewing(null);
    setPreviewContent(null);
    setPreviewError(null);
    setPreviewLoading(false);
  };

  if (attachments.length === 0) {
    return <p className="text-sm text-muted-foreground">{labels.empty}</p>;
  }

  return (
    <>
      <ul className="divide-y rounded-md border bg-card">
        {attachments.map((a) => {
          const Icon = iconForFile(a.name);
          return (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2">
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{a.name}</div>
                <div className="text-xs text-muted-foreground">
                  {formatFileSize(a.size)} • {formatDate(a.addedAt, language)}
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void openPreview(a)}
              >
                <Eye className="h-3.5 w-3.5 me-1" />
                {labels.view}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={downloadingId === a.id}
                onClick={() => void handleDownload(a)}
              >
                <Download className="h-3.5 w-3.5 me-1" />
                {labels.download}
              </Button>
            </li>
          );
        })}
      </ul>

      <AttachmentPreviewDialog
        attachment={previewing}
        content={previewContent}
        loading={previewLoading}
        error={previewError}
        onClose={closePreview}
        onDownload={() => {
          if (previewing) void handleDownload(previewing);
        }}
        labels={{
          size: labels.previewSize,
          download: labels.download,
          close: labels.previewClose,
          loadFailed: labels.viewFailed,
          unsupported: labels.previewUnsupported,
          loading: labels.previewLoading,
        }}
      />
    </>
  );
}
