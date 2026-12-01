/**
 * The signed-in user's signature image — upload, preview and remove.
 *
 * ── Why this is its OWN component, not `AttachmentsPicker` ─────────────────
 *
 * `AttachmentsPicker` is a multi-file, DEFERRED picker: it holds an array
 * of `AttachmentDraft`s that are uploaded later in one request. A signature
 * is a single, immediate file. The picker also allows PDF/DOC/XLS/TXT/CSV
 * and caps at 10 MB, where a signature is PNG/JPEG/WEBP and 2 MB, and its
 * nine-key `labels` prop is largely meaningless here. Parameterising it
 * would mean rewriting it.
 *
 * ── Why the preview is an object URL, not an `<img src>` ──────────────────
 *
 * The content endpoint is Bearer-authenticated and the backend sets no
 * cookies, so a plain `<img src="/api/v1/auth/me/signature/content">`
 * would arrive without the `Authorization` header and 401. The bytes are
 * fetched as a blob and turned into an object URL instead — the same shape
 * `AttachmentsList` uses for attachment previews.
 *
 * The signature is NOT mirrored in RTL: a signature is a picture of a
 * person's mark, and flipping it would misrepresent them.
 */
import { useEffect, useRef, useState } from "react";
import { UploadCloud } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Label } from "@/shared/ui/label";
import { cn } from "@/shared/lib/utils";
import { describeApiError } from "@/infrastructure/api/errors";
import {
  MAX_SIGNATURE_BYTES,
  SIGNATURE_ACCEPT_ATTR,
} from "@/infrastructure/api/clients/signatureApi";
import {
  useDeleteMySignature,
  useMySignature,
  useUploadMySignature,
} from "@/infrastructure/api/tanstack-queries";
import type { ProfileLabels } from "@/shared/i18n/domains/profile";

/** The image types the backend accepts. */
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

/** The file extensions the backend accepts. */
const ALLOWED_EXT = new Set(["png", "jpg", "jpeg", "webp"]);

/**
 * Whether a picked file may be uploaded.
 *
 * The extension AND the declared MIME must both be allowed. The browser's
 * `file.type` comes from the OS registry and is EMPTY for unknown types,
 * so it is only checked when present. The SERVER re-validates by magic
 * bytes regardless — this is a fast local check, not the authority.
 */
export function validateSignatureFile(
  file: File,
): "badType" | "tooLarge" | null {
  const dot = file.name.lastIndexOf(".");
  const ext = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  if (!ALLOWED_EXT.has(ext)) return "badType";
  if (file.type && !ALLOWED_MIME.has(file.type)) return "badType";
  if (file.size > MAX_SIGNATURE_BYTES) return "tooLarge";
  return null;
}

interface SignatureUploaderProps {
  /** Whether the profile says a signature is on file. */
  hasSignature: boolean;
  /** The labels for the current language. */
  labels: ProfileLabels;
}

export function SignatureUploader({
  hasSignature,
  labels,
}: SignatureUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const signatureQuery = useMySignature(hasSignature);
  const upload = useUploadMySignature();
  const remove = useDeleteMySignature();

  // The bytes arrive as a Blob; an object URL renders them. The URL is
  // revoked when the blob changes or the component unmounts — otherwise
  // every preview leaks a blob for the page's lifetime.
  useEffect(() => {
    const blob = signatureQuery.data;
    if (!blob) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [signatureQuery.data]);

  function handleFile(file: File) {
    const problem = validateSignatureFile(file);
    if (problem === "tooLarge") {
      toast.error(labels.signatureTooLarge);
      return;
    }
    if (problem === "badType") {
      toast.error(labels.signatureBadType);
      return;
    }
    upload.mutate(file, {
      onSuccess: () => toast.success(labels.signatureUploaded),
      onError: (err) => {
        const message = describeApiError(err, "en");
        toast.error(message.en);
      },
    });
  }

  function handleBrowse(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset the value so picking the SAME file again still fires `change`.
    e.target.value = "";
    if (file) handleFile(file);
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  function handleRemove() {
    remove.mutate(undefined, {
      onSuccess: () => toast.success(labels.signatureRemoved),
      onError: (err) => {
        const message = describeApiError(err, "en");
        toast.error(message.en);
      },
    });
  }

  const busy = upload.isPending || remove.isPending;

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="profileSignature">{labels.signatureTitle}</Label>
        <p className="text-xs text-muted-foreground">
          {labels.signatureDescription}
        </p>
      </div>

      {previewUrl ? (
        <div className="flex flex-wrap items-center gap-4">
          <img
            src={previewUrl}
            alt={labels.signatureAlt}
            className="h-24 max-w-full rounded-md border bg-background object-contain p-2"
          />
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              {labels.signatureChange}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={handleRemove}
            >
              {remove.isPending ? labels.signatureRemoving : labels.signatureRemove}
            </Button>
          </div>
        </div>
      ) : (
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
            "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors",
            isDragging
              ? "border-primary bg-primary/5"
              : "border-muted-foreground/40 bg-muted/20 hover:bg-muted/40",
          )}
        >
          <UploadCloud
            className={cn(
              "h-7 w-7",
              isDragging ? "text-primary" : "text-muted-foreground opacity-50",
            )}
          />
          <div className="text-sm font-medium">
            {upload.isPending ? labels.signatureUploading : labels.signatureChoose}
          </div>
          <div className="text-xs text-muted-foreground">
            {labels.signatureBadType}
          </div>
          <input
            ref={inputRef}
            id="profileSignature"
            type="file"
            accept={SIGNATURE_ACCEPT_ATTR}
            onChange={handleBrowse}
            className="hidden"
          />
        </div>
      )}

      {signatureQuery.isError && (
        <p className="text-xs text-destructive">
          {labels.signatureLoadFailed}
        </p>
      )}
    </div>
  );
}
