import type { SeededBackend } from "@dkm/api-gateway";
import { seedInMemoryGraph } from "@dkm/api-gateway";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AppProviders } from "../src/App";
import { createBackendHandler } from "../src/mocks/handlers";
import { mockServer } from "../src/mocks/server";
import { CapabilityMapScreen } from "../src/screens/CapabilityMapScreen";

/**
 * The full Feature 11 journey (#92, issue TDD list): **seed → refine (rename + move) → accept**,
 * exercised end-to-end through the real gateway schema + refinement service over MSW on a fresh
 * backend — the integration net over everything the per-slice tests cover in isolation. The
 * final grid must reflect every step: the renamed node keeps its children (denormalised
 * write-through), the moved node sits under its new domain, and bulk acceptance clears every
 * proposal flag without erasing the seeded provenance semantics.
 */
describe("CapabilityMapScreen — seed → refine → accept journey", () => {
  beforeAll(() => mockServer.listen({ onUnhandledRequest: "bypass" }));
  afterEach(() => mockServer.resetHandlers());
  afterAll(() => mockServer.close());

  it("carries a seeded model through rename, move and accept-all", { timeout: 30000 }, async () => {
    const backend: SeededBackend = await seedInMemoryGraph();
    mockServer.use(createBackendHandler(() => backend));

    render(
      <AppProviders>
        <CapabilityMapScreen />
      </AppProviders>,
    );

    // 1. Seed a starter model from the toolbar dialog.
    await userEvent.click(screen.getByRole("radio", { name: /normalised ea model/i }));
    await userEvent.click(await screen.findByRole("button", { name: /seed a model/i }));
    const dialog = screen.getByRole("dialog", { name: /seed a model/i });
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: /describe/i }),
      "asset manager, incl. stewardship",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: /seed/i }));
    await within(dialog).findByRole("status");
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));

    // 2. Enter Refine mode; the seeded proposals arrive flagged.
    await userEvent.click(await screen.findByRole("button", { name: /refine/i }));
    const grid = await screen.findByRole("list", {
      name: "Business-architecture capability grid",
    });
    const clientReporting = await within(grid).findByText("Client Reporting");
    expect(clientReporting.closest("div")).toHaveTextContent(/proposed/i);

    // 3. Rename a seeded capability — its seeded child must follow (write-through).
    await userEvent.click(within(grid).getByRole("button", { name: "Rename Client Reporting" }));
    const renameInput = within(grid).getByRole("textbox", {
      name: "New name for Client Reporting",
    });
    await userEvent.clear(renameInput);
    await userEvent.type(renameInput, "Client Insights{Enter}");
    const renamed = await within(grid).findByText("Client Insights");
    expect(within(grid).queryByText("Client Reporting")).not.toBeInTheDocument();
    expect(renamed.closest("li,div")).not.toBeNull();
    expect(within(grid).getByText("Performance Reporting")).toBeInTheDocument();

    // 4. Move a seeded capability to another domain via the picker.
    await userEvent.click(
      within(grid).getByRole("button", { name: "Move Investment Research" }),
    );
    const picker = screen.getByRole("dialog", { name: /move investment research/i });
    await userEvent.type(
      within(picker).getByRole("textbox", { name: /search/i }),
      "Client & Distribution{Enter}",
    );
    await waitFor(() => {
      const banner = within(grid).getByText("Client & Distribution");
      const section = banner.closest("ul[aria-label] > li") as HTMLElement;
      expect(within(section).getByText("Investment Research")).toBeInTheDocument();
    });

    // 5. Accept everything — no proposal flags remain, the refined nodes survive.
    await userEvent.click(await screen.findByRole("button", { name: /accept all \(\d+\)/i }));
    await waitFor(
      () => {
        expect(screen.queryAllByText(/proposed/i)).toHaveLength(0);
      },
      { timeout: 10000 },
    );
    expect(within(grid).getByText("Client Insights")).toBeInTheDocument();
    expect(within(grid).getByText("Investment Research")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /accept all/i })).not.toBeInTheDocument();
  });
});
