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
 * The "Move to…" parent picker (Feature 11, #92 — spec §5): the keyboard-accessible re-parenting
 * path. Level-aware — a tile can only move under a parent exactly one level above — and
 * searchable. Both this picker and drag-and-drop drive the same `refineCapability` REPARENT
 * mutation. Exercised over MSW running the real gateway schema on a fresh backend per test.
 */
describe("CapabilityMapScreen — Move to… picker", () => {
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

  /** The banner section (PosterSection root) a domain heading belongs to. */
  const domainSection = (grid: HTMLElement, domainName: string): HTMLElement => {
    const banner = within(grid).getByText(domainName);
    // Walk up to the <li> that hosts this domain's whole poster section.
    const section = banner.closest("ul[aria-label] > li");
    expect(section).not.toBeNull();
    return section as HTMLElement;
  };

  it("moves a capability to another domain by picking from the searchable picker", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();

    await userEvent.click(within(grid).getByRole("button", { name: "Move Trading & Execution" }));
    const dialog = screen.getByRole("dialog", { name: /move trading & execution/i });

    // Search narrows the candidates, then the pick fires the REPARENT mutation.
    await userEvent.type(within(dialog).getByRole("textbox", { name: /search/i }), "Operations");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Operations & Fund Administration" }),
    );

    await waitFor(() => {
      const section = domainSection(grid, "Operations & Fund Administration");
      expect(within(section).getByText("Trading & Execution")).toBeInTheDocument();
    });
  });

  it("offers only parents exactly one level above (level-aware picker)", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();

    await userEvent.click(within(grid).getByRole("button", { name: "Move Trading & Execution" }));
    const dialog = screen.getByRole("dialog", { name: /move trading & execution/i });

    // L1 domains are offered…
    expect(within(dialog).getByRole("button", { name: "Risk & Compliance" })).toBeInTheDocument();
    // …but a fellow L2 capability is not a legal parent for an L2.
    expect(
      within(dialog).queryByRole("button", { name: "Portfolio Management" }),
    ).not.toBeInTheDocument();
  });

  it("supports the keyboard-only path: search then Enter picks the match", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();

    await userEvent.click(within(grid).getByRole("button", { name: "Move Trading & Execution" }));
    const search = within(
      screen.getByRole("dialog", { name: /move trading & execution/i }),
    ).getByRole("textbox", { name: /search/i });

    await userEvent.type(search, "Data & Analytics{Enter}");

    await waitFor(() => {
      const section = domainSection(grid, "Data & Analytics");
      expect(within(section).getByText("Trading & Execution")).toBeInTheDocument();
    });
  });

  it("offers no Move on domains (nothing above L1) nor on classified evidence cells", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();

    expect(
      within(grid).queryByRole("button", { name: "Move Investment Management" }),
    ).not.toBeInTheDocument();
    // "Authorisation" is a classified placement, not a curated node.
    expect(
      within(grid).queryByRole("button", { name: "Move Authorisation" }),
    ).not.toBeInTheDocument();
  });
});
