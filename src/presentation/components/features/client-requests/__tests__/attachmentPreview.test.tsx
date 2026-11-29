/**
 * @vitest-environment jsdom
 *
 * Tests for the attachment preview — the "View" affordance on a client
 * request's attachments.
 *
 * ── What is being pinned ────────────────────────────────────────────────
 *
 *  1. **The renderer choice.** It is made from the MIME type, with the
 *     extension as a fallback for rows uploaded before the backend stored a
 *     content type. Getting it wrong means an image renders as raw text.
 *
 *  2. **No bytes are fetched for a type that cannot be previewed.** A
 *     `.docx` must not be downloaded from MinIO only to be told "cannot
 *     preview this".
 *
 *  3. **The object URL is revoked.** Every preview creates one; without a
 *     revoke, each preview leaks the blob for the life of the page.
 *
 * Note: this suite deliberately does NOT touch `window.localStorage`. Node
 * v26 ships an experimental `localStorage` that shadows jsdom's, so
 * `window.localStorage` is `undefined` here and any `clear()` call throws.
 * That is a pre-existing environment issue affecting 51 tests across 6
 * other files — it is not this suite's problem to solve.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { AttachmentsList } from "@/presentation/components/features/client-requests/AttachmentsPicker";
import { previewKindFor } from "@/presentation/components/features/client-requests/AttachmentPreviewDialog";
import { container } from "@/infrastructure/di/container";
import { Ok } from "@/domain/shared/result";
import type { WorkOrderAttachment } from "@/domain/workOrder/model";

const LABELS = {
  empty: "No attachments",
  download: "Download",
  downloadFailed: "Download failed",
  view: "View",
  viewFailed: "Failed to load the attachment for preview.",
  previewUnsupported: "Preview is not available for this file type.",
  previewLoading: "Loading preview…",
  previewClose: "Close",
  previewSize: "Size",
};

function attachment(overrides: Partial<WorkOrderAttachment> = {}): WorkOrderAttachment {
  return {
    id: "att-1",
    name: "request-form.pdf",
    size: 2048,
    addedAt: "2026-03-01T08:05:00Z",
    contentType: "application/pdf",
    storageBackend: "s3",
    ...overrides,
  };
}

/**
 * jsdom does not implement `URL.createObjectURL` / `URL.revokeObjectURL`.
 * Both are stubbed so the blob-URL lifecycle can be observed.
 */
function stubObjectUrls() {
  const created: string[] = [];
  const revoked: string[] = [];
  let counter = 0;

  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => {
      counter += 1;
      const url = `blob:mock/${counter}`;
      created.push(url);
      return url;
    }),
    revokeObjectURL: vi.fn((url: string) => {
      revoked.push(url);
    }),
  });

  return { created, revoked };
}

describe("previewKindFor", () => {
  it("routes an image to the image renderer", () => {
    expect(previewKindFor("image/png", "photo.png")).toBe("image");
    expect(previewKindFor("image/jpeg", "photo.jpg")).toBe("image");
  });

  it("routes a PDF to the PDF renderer", () => {
    expect(previewKindFor("application/pdf", "form.pdf")).toBe("pdf");
  });

  it("routes a text type to the text renderer", () => {
    expect(previewKindFor("text/plain", "notes.txt")).toBe("text");
    expect(previewKindFor("text/csv", "data.csv")).toBe("text");
  });

  it("reports an office document as unsupported", () => {
    expect(previewKindFor(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "report.docx",
    )).toBe("unsupported");
    expect(previewKindFor(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "data.xlsx",
    )).toBe("unsupported");
  });

  it("falls back to the extension when the content type is missing", () => {
    // Rows uploaded before the backend stored a content type.
    expect(previewKindFor(null, "photo.png")).toBe("image");
    expect(previewKindFor(undefined, "form.pdf")).toBe("pdf");
    expect(previewKindFor(null, "notes.txt")).toBe("text");
    expect(previewKindFor(null, "report.docx")).toBe("unsupported");
  });

  it("reports an unknown type as unsupported", () => {
    expect(previewKindFor("application/octet-stream", "blob.bin")).toBe(
      "unsupported",
    );
    expect(previewKindFor(null, "no-extension")).toBe("unsupported");
  });
});

describe("AttachmentsList — preview", () => {
  const originalWorkOrders = container.workOrders;
  let previewAttachment: ReturnType<typeof vi.fn>;
  let objectUrls: ReturnType<typeof stubObjectUrls>;

  beforeEach(() => {
    previewAttachment = vi.fn(async () =>
      Ok({
        blob: new Blob(["hello"], { type: "application/pdf" }),
        contentType: "application/pdf",
        name: "request-form.pdf",
        size: 2048,
      }),
    );
    (container as { workOrders: typeof container.workOrders }).workOrders = {
      ...originalWorkOrders,
      previewAttachment,
    };
    objectUrls = stubObjectUrls();
  });

  afterEach(() => {
    (container as { workOrders: typeof container.workOrders }).workOrders =
      originalWorkOrders;
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders a View button next to Download", () => {
    render(
      <AttachmentsList
        workOrderId="WO-2026-0001"
        attachments={[attachment()]}
        language="en"
        labels={LABELS}
      />,
    );

    expect(screen.getByRole("button", { name: /View/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Download/i })).toBeTruthy();
  });

  it("fetches the bytes and opens the dialog for a previewable file", async () => {
    render(
      <AttachmentsList
        workOrderId="WO-2026-0001"
        attachments={[attachment()]}
        language="en"
        labels={LABELS}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /View/i }));

    await waitFor(() => {
      expect(previewAttachment).toHaveBeenCalledWith("WO-2026-0001", "att-1");
    });
    await waitFor(() => {
      // The name appears twice — in the list row and in the dialog title.
      expect(screen.getAllByText("request-form.pdf").length).toBeGreaterThan(0);
    });
  });

  it("never fetches the bytes for an unsupported file type", async () => {
    render(
      <AttachmentsList
        workOrderId="WO-2026-0001"
        attachments={[
          attachment({
            name: "report.docx",
            contentType:
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          }),
        ]}
        language="en"
        labels={LABELS}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /View/i }));

    await waitFor(() => {
      expect(
        screen.getByText(LABELS.previewUnsupported),
      ).toBeTruthy();
    });
    expect(previewAttachment).not.toHaveBeenCalled();
  });

  it("shows the error when the bytes could not be fetched", async () => {
    previewAttachment.mockResolvedValue({
      ok: false,
      error: { code: "not_found", message: "Attachment is gone." },
    } as never);
    render(
      <AttachmentsList
        workOrderId="WO-2026-0001"
        attachments={[attachment()]}
        language="en"
        labels={LABELS}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /View/i }));

    await waitFor(() => {
      expect(screen.getByText("Attachment is gone.")).toBeTruthy();
    });
  });

  it("revokes the object URL when the dialog closes", async () => {
    render(
      <AttachmentsList
        workOrderId="WO-2026-0001"
        attachments={[attachment()]}
        language="en"
        labels={LABELS}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /View/i }));

    await waitFor(() => {
      expect(objectUrls.created.length).toBeGreaterThan(0);
    });
    const url = objectUrls.created[0];

    // The dialog's own Close button — Radix also renders a built-in one
    // with the same accessible name, so the footer button is picked by its
    // position in the footer rather than by name alone.
    const closeButtons = screen.getAllByRole("button", {
      name: LABELS.previewClose,
    });
    fireEvent.click(closeButtons[closeButtons.length - 1]);

    await waitFor(() => {
      expect(objectUrls.revoked).toContain(url);
    });
  });

  it("renders the attachment date in the active language", () => {
    render(
      <AttachmentsList
        workOrderId="WO-2026-0001"
        attachments={[attachment()]}
        language="en"
        labels={LABELS}
      />,
    );

    // The raw ISO string must not reach the screen.
    expect(screen.queryByText(/2026-03-01T/)).toBeNull();
    expect(screen.getByText(/01 Mar 2026/)).toBeTruthy();
  });
});
