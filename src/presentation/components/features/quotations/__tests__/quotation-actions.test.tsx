/**
 * @vitest-environment jsdom
 *
 * The quotation actions bar — Print and Download PDF.
 *
 * ── The rule this pins ────────────────────────────────────────────────────
 *
 * The wizard's Save step renders a quotation that has NOT been issued yet:
 * its number is absent or is still a draft number (`QUO-YYYY-DNNNN`), and it
 * changes the moment the BDM presses "Issue". Offering a PDF download there
 * is how a draft reaches a client with a number that will not survive.
 *
 * So the Save step shows **Print only**. The issued-quotation detail page
 * keeps **both** — there the document is final.
 *
 * The shared component therefore gates the PDF button on `showDownload`,
 * which defaults to ON so the detail page needs no change.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AppProvider } from "@/presentation/providers/AppContext";
import { QuotationActions } from "../QuotationActions";

afterEach(() => {
  cleanup();
});

function renderActions(props: {
  onDownload?: () => void;
  showDownload?: boolean;
}) {
  const onPrint = vi.fn();
  const onDownload = props.onDownload ?? vi.fn();
  render(
    <AppProvider>
      <QuotationActions
        onPrint={onPrint}
        onDownload={onDownload}
        showDownload={props.showDownload}
      />
    </AppProvider>,
  );
  return { onPrint, onDownload };
}

describe("quotation actions", () => {
  it("offers both actions by default", () => {
    // The issued-quotation detail page relies on this default — it passes no
    // `showDownload` and must keep the PDF button.
    renderActions({});

    expect(screen.getByRole("button", { name: /print/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /download pdf/i })).toBeTruthy();
  });

  it("hides the PDF download when showDownload is false", () => {
    // The wizard's Save step.
    renderActions({ showDownload: false });

    expect(screen.getByRole("button", { name: /print/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /download pdf/i })).toBeNull();
  });

  it("still offers Print when the download is hidden", () => {
    const { onPrint } = renderActions({ showDownload: false });

    const print = screen.getByRole("button", { name: /print/i });
    print.click();

    expect(onPrint).toHaveBeenCalledTimes(1);
  });

  it("hides the PDF button when no download handler is given", () => {
    // A surface with nothing to download must not render a dead button.
    render(
      <AppProvider>
        <QuotationActions onPrint={vi.fn()} />
      </AppProvider>,
    );

    expect(screen.getByRole("button", { name: /print/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /download pdf/i })).toBeNull();
  });
});
