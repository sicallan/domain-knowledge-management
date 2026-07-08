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
 * Refine-mode edits (Feature 11, #92 — spec §5): rename inline, add child, remove — each firing
 * the corresponding `refineCapability` action against the real gateway schema over MSW (fresh
 * backend per test). Rename exercises the denormalised-parent write-through end to end: the
 * renamed column keeps its classified children.
 */
describe("CapabilityMapScreen — Refine-mode edits", () => {
  beforeAll(() => mockServer.listen({ onUnhandledRequest: "bypass" }));
  afterEach(() => mockServer.resetHandlers());
  afterAll(() => mockServer.close());

  const useFreshBackend = async (): Promise<SeededBackend> => {
    const backend = await seedInMemoryGraph();
    mockServer.use(createBackendHandler(() => backend));
    return backend;
  };

  const renderScreen = () =>
    render(
      <AppProviders>
        <CapabilityMapScreen />
      </AppProviders>,
    );

  const enterRefine = async () => {
    await userEvent.click(screen.getByRole("radio", { name: /normalised ea model/i }));
    await userEvent.click(await screen.findByRole("button", { name: /refine/i }));
    return screen.findByRole("list", { name: "Business-architecture capability grid" });
  };

  it("renames a tile inline and keeps its children attached", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();

    // The classified evidence beneath the column, before the rename.
    expect(within(grid).getByText("Authorisation")).toBeInTheDocument();

    await userEvent.click(
      within(grid).getByRole("button", { name: "Rename Trading & Execution" }),
    );
    const input = within(grid).getByRole("textbox", {
      name: "New name for Trading & Execution",
    });
    await userEvent.clear(input);
    await userEvent.type(input, "Trade Execution{Enter}");

    // The rename lands and the projection refetches…
    expect(await within(grid).findByText("Trade Execution")).toBeInTheDocument();
    expect(within(grid).queryByText("Trading & Execution")).not.toBeInTheDocument();
    // …and the denormalised write-through keeps the classified child under the renamed column.
    expect(within(grid).getByText("Authorisation")).toBeInTheDocument();
  });

  it("cancels an inline rename with Escape without writing", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();

    await userEvent.click(
      within(grid).getByRole("button", { name: "Rename Trading & Execution" }),
    );
    const input = within(grid).getByRole("textbox", {
      name: "New name for Trading & Execution",
    });
    await userEvent.clear(input);
    await userEvent.type(input, "Junk{Escape}");

    expect(within(grid).getByText("Trading & Execution")).toBeInTheDocument();
    expect(within(grid).queryByText("Junk")).not.toBeInTheDocument();
  });

  it("adds a function under a capability column", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();

    await userEvent.click(
      within(grid).getByRole("button", { name: "Add function to Trading & Execution" }),
    );
    await userEvent.type(
      within(grid).getByRole("textbox", { name: "New function under Trading & Execution" }),
      "Order Routing{Enter}",
    );

    // The hand-authored node arrives — and it is the user's own, not a proposal.
    const cell = (await within(grid).findByText("Order Routing")).closest("li");
    expect(cell).toHaveTextContent(/function/i);
    expect(cell).not.toHaveTextContent(/proposed/i);
  });

  it("adds a capability under a domain banner", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();

    await userEvent.click(
      within(grid).getByRole("button", { name: "Add capability to Investment Management" }),
    );
    await userEvent.type(
      within(grid).getByRole("textbox", { name: "New capability under Investment Management" }),
      "Manager Research{Enter}",
    );

    const column = (await within(grid).findByText("Manager Research")).closest("div");
    expect(column).toHaveTextContent(/capability/i);
  });

  it("removes a tile (soft retire) from the grid", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();

    expect(within(grid).getByText("Security Selection")).toBeInTheDocument();
    await userEvent.click(within(grid).getByRole("button", { name: "Remove Security Selection" }));

    await waitFor(() => {
      expect(within(grid).queryByText("Security Selection")).not.toBeInTheDocument();
    });
  });

  it("offers no edit affordances outside Refine mode", async () => {
    await useFreshBackend();
    renderScreen();
    await enterRefine();
    // Leave Refine mode again: the grid returns to the read-only poster.
    await userEvent.click(screen.getByRole("button", { name: /refine/i }));
    expect(screen.queryByRole("button", { name: /^rename/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^remove/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^add/i })).not.toBeInTheDocument();
  });
});
