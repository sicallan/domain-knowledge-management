import type { SeededBackend } from "@dkm/api-gateway";
import { devQueryContext, seedInMemoryGraph } from "@dkm/api-gateway";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "vitest-axe";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AppProviders } from "../src/App";
import { createBackendHandler } from "../src/mocks/handlers";
import { mockServer } from "../src/mocks/server";
import { CapabilityMapScreen } from "../src/screens/CapabilityMapScreen";
import { AXE_OPTIONS } from "./helpers";

/**
 * ✎ Refine mode + the accept flow (Feature 11, #92 — spec §5): the grid is **read-only by
 * default**; entering Refine reveals per-tile affordances. Accepting is per-node (✓) or bulk
 * ("Accept all (N)") and **never cascades** — a parent's acceptance says nothing about its
 * children. Exercised over MSW running the real gateway schema + refinement service on a fresh
 * backend per test, pre-seeded through the real `seedModel` (the deterministic fake starter).
 */
describe("CapabilityMapScreen — Refine mode & accept flow", () => {
  beforeAll(() => mockServer.listen({ onUnhandledRequest: "bypass" }));
  afterEach(() => mockServer.resetHandlers());
  afterAll(() => mockServer.close());

  /** A fresh backend whose spine already holds the fake starter's seeded proposals. */
  const useSeededBackend = async (): Promise<SeededBackend> => {
    const backend = await seedInMemoryGraph();
    await backend.refinement.seedModel("asset manager", devQueryContext());
    mockServer.use(createBackendHandler(() => backend));
    return backend;
  };

  const renderScreen = () =>
    render(
      <AppProviders>
        <CapabilityMapScreen />
      </AppProviders>,
    );

  const switchToEA = async () => {
    await userEvent.click(screen.getByRole("radio", { name: /normalised ea model/i }));
  };

  const enterRefine = async () => {
    await userEvent.click(await screen.findByRole("button", { name: /refine/i }));
    return screen.findByRole("list", { name: "Business-architecture capability grid" });
  };

  it("keeps the grid read-only until Refine mode is entered", async () => {
    await useSeededBackend();
    renderScreen();
    await switchToEA();
    await userEvent.click(await screen.findByRole("button", { name: /capability grid/i }));
    await screen.findByRole("list", { name: "Business-architecture capability grid" });
    // Consume-vs-edit separation: no accept affordances outside Refine mode.
    expect(screen.queryByRole("button", { name: /^accept/i })).not.toBeInTheDocument();
    // The ✎ toggle sits with the diagram-style switch, off by default.
    expect(await screen.findByRole("button", { name: /refine/i })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("entering Refine shows the grid with ✓ accept on proposed tiles only", async () => {
    await useSeededBackend();
    renderScreen();
    await switchToEA();
    const grid = await enterRefine();
    // A seeded proposal offers accept…
    expect(
      within(grid).getByRole("button", { name: "Accept Client & Distribution" }),
    ).toBeInTheDocument();
    // …a hand-authored spine node does not.
    expect(
      within(grid).queryByRole("button", { name: "Accept Investment Management" }),
    ).not.toBeInTheDocument();
  });

  it("accepts a single node without cascading to its children", async () => {
    await useSeededBackend();
    renderScreen();
    await switchToEA();
    const grid = await enterRefine();

    await userEvent.click(
      within(grid).getByRole("button", { name: "Accept Client & Distribution" }),
    );

    // The accepted domain sheds its proposal flag…
    await waitFor(() => {
      const banner = within(grid).getByText("Client & Distribution").closest("div");
      expect(banner).not.toHaveTextContent(/proposed/i);
    });
    // …but its seeded child is untouched (no cascade — spec §5).
    expect(within(grid).getByText("Client Reporting").closest("div")).toHaveTextContent(
      /proposed/i,
    );
  });

  // Bulk accept fires one mutation per proposal (10 for the fake starter), each refetching the
  // projection — slow in jsdom, so this test gets a wider budget than the 5 s default.
  it("bulk-accepts every proposal via Accept all (N)", { timeout: 20000 }, async () => {
    await useSeededBackend();
    renderScreen();
    await switchToEA();
    await enterRefine();

    // The toolbar counts the outstanding proposals (the fake starter creates 10 new nodes).
    const acceptAll = await screen.findByRole("button", { name: /accept all \(\d+\)/i });
    await userEvent.click(acceptAll);

    // Every proposal is accepted node-by-node; no proposal flags remain anywhere.
    await waitFor(
      () => {
        expect(screen.queryAllByText(/proposed/i)).toHaveLength(0);
      },
      { timeout: 5000 },
    );
    // Nothing left to accept: the bulk action disappears.
    expect(screen.queryByRole("button", { name: /accept all/i })).not.toBeInTheDocument();
  });

  it("passes an axe accessibility baseline in Refine mode", async () => {
    await useSeededBackend();
    const { container } = renderScreen();
    await switchToEA();
    await enterRefine();
    expect(await axe(container, AXE_OPTIONS)).toHaveNoViolations();
  });
});
