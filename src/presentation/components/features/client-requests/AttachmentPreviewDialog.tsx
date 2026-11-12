// =========================================================================
// AttachmentPreviewDialog — preview an attachment without downloading it.
//
// The content endpoint is Bearer-authenticated, so the bytes have to be
// fetched by the app and handed to the browser as a blob URL — a plain
// `<a href>` would arrive without the `Authorization` header.
//
// The renderer is chosen from the MIME type BEFORE the bytes are fetched,
// so a `.docx` never downloads only to be told it cannot be shown.
// =========================================================================

import { useEffect, useState } from "react";
import { Download, FileQuestion } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { formatFileSize } from "@/shared/lib/file-size";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import type {
  AttachmentContent,
  WorkOrderAttachment,
} from "@/domain/workOrder/model";

/**
 * How an attachment can be shown.
 *
 * `unsupported` means the file exists and can be downloaded, but the browser
 * cannot render it inline (doc/docx/xls/xlsx and anything else).
 */
export type PreviewKind = "image" | "pdf" | "text" | "unsupported";

/**
 * Decide how an attachment should be previewed.
 *
 * The MIME type is the primary signal — a `.txt` upload carries `text/plain`,
 * so the name alone is not enough. The extension is only a fallback for rows
 * uploaded before the backend stored a content type.
 */
export function previewKindFor(
  contentType: string | null | undefined,
  name: string,
): PreviewKind {
  const type = (contentType ?? "").toLowerCase().trim();
  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf") return "pdf";
  if (type.startsWith("text/")) return "text";

  // A missing content type is common on older rows — fall back to the
  // extension so a seeded PNG is still previewable.
  const dot = name.lastIndexOf(".");
  const ext = dot === -1 ? "" : name.slice(dot).toLowerCase();
  if (ext === ".pdf") return "pdf";
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"].includes(ext)) {
    return "image";
  }
  if ([".txt", ".csv", ".md", ".log"].includes(ext)) return "text";
  return "unsupported";
}

export interface AttachmentPreviewLabels {
  /** Shown as the dialog subtitle — the file's size. */
  size: string;
  /** The Download button in the footer. */
  download: string;
  /** The Close button in the footer. */
  close: string;
  /** Shown when the bytes could not be fetched. */
  loadFailed: string;
  /** Shown for a file type the browser cannot render inline. */
  unsupported: string;
  /** Shown while the bytes are being fetched. */
  loading: string;
}

interface AttachmentPreviewDialogProps {
  /** The attachment being previewed, or null when the dialog is closed. */
  attachment: WorkOrderAttachment | null;
  /** The fetched bytes, or null while loading / on failure. */
  content: AttachmentContent | null;
  loading: boolean;
  error: string | null;
  /** Called when the user closes the dialog or the download fails. */
  onClose: () => void;
  /**
   * Called when the user asks to download the file instead.
   *
   * The download flow already exists in `AttachmentsList`; the dialog
   * delegates to it rather than re-implementing the object-URL dance.
   */
  onDownload: () => void;
  labels: AttachmentPreviewLabels;
}

/**
 * The preview dialog.
 *
 * The object URL is created when the content arrives and revoked when it is
 * replaced or the dialog closes. Without that, every preview would leak the
 * blob for the life of the page.
 */
export function AttachmentPreviewDialog({
  attachment,
  content,
  loading,
  error,
  onClose,
  onDownload,
  labels,
}: AttachmentPreviewDialogProps) {
  const kind = previewKindFor(attachment?.contentType, attachment?.name ?? "");
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);

  // The object URL is owned by this effect: it is revoked on close, on
  // unmount, and when the user picks a different attachment.
  useEffect(() => {
    if (!content || (kind !== "image" && kind !== "pdf")) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(content.blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [content, kind]);

  // Text is read into the component rather than rendered from a blob URL —
  // it inherits the app's styling and needs no second URL to revoke.
  useEffect(() => {
    let cancelled = false;
    if (!content || kind !== "text") {
      setText(null);
      return;
    }
    void content.blob.text().then((value) => {
      if (!cancelled) setText(value);
    });
    return () => {
      cancelled = true;
    };
  }, [content, kind]);

  const open = attachment !== null;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="pe-8">{attachment?.name}</DialogTitle>
          <DialogDescription>
            {attachment
              ? `${labels.size}: ${formatFileSize(attachment.size)}`
              : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-[40vh]">
          {loading ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              {labels.loading}
            </p>
          ) : error ? (
            <p className="py-16 text-center text-sm text-destructive">
              {error}
            </p>
          ) : kind === "unsupported" ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <FileQuestion className="h-10 w-10 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {labels.unsupported}
              </p>
            </div>
          ) : kind === "image" ? (
            objectUrl ? (
              <img
                src={objectUrl}
                alt={attachment?.name ?? ""}
                className="mx-auto max-h-[70vh] w-auto"
              />
            ) : null
          ) : kind === "pdf" ? (
            objectUrl ? (
              <iframe
                src={objectUrl}
                title={attachment?.name ?? ""}
                className="h-[70vh] w-full rounded-md border"
              />
            ) : null
          ) : text !== null ? (
            <pre
              dir="auto"
              className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-xs"
            >
              {text}
            </pre>
          ) : null}
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {labels.close}
          </Button>
          <Button type="button" onClick={onDownload}>
            <Download className="h-3.5 w-3.5 me-1" />
            {labels.download}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
