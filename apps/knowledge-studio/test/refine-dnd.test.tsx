import type { SeededBackend } from "@dkm/api-gateway";
import { seedInMemoryGraph } from "@dkm/api-gateway";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AppProviders } from "../src/App";
import { createBackendHandler } from "../src/mocks/handlers";
import { mockServer } from "../src/mocks/server";
import { CapabilityMapScreen } from "../src/screens/CapabilityMapScreen";

/**
 * Drag-and-drop re-parenting — the pointer path (Feature 11, #92 — spec §5). The gesture
 * mechanics live behind dnd-kit; what the screen owns is (a) grab handles on movable curated
 * tiles in Refine mode (keyboard-liftable via dnd-kit's KeyboardSensor) and (b) resolving a
 * drop to the same REPARENT mutation the picker fires — the latter covered by the pure
 * `dropToReparent` tests. Here: the handles appear exactly where moving is legal.
 */
describe("CapabilityMapScreen — drag-and-drop handles", () => {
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

  it("offers a drag handle on movable curated tiles in Refine mode", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();
    expect(within(grid).getByRole("button", { name: "Drag Trading & Execution" })).toBeInTheDocument();
  });

  it("offers no drag handle on domains, classified cells, or outside Refine mode", async () => {
    await useFreshBackend();
    renderScreen();
    const grid = await enterRefine();
    // L1 has nothing above it; classified cells are evidence, not curated tiles.
    expect(
      within(grid).queryByRole("button", { name: "Drag Investment Management" }),
    ).not.toBeInTheDocument();
    expect(
      within(grid).queryByRole("button", { name: "Drag Authorisation" }),
    ).not.toBeInTheDocument();

    // Leaving Refine mode removes every handle.
    await userEvent.click(screen.getByRole("button", { name: /refine/i }));
    expect(screen.queryByRole("button", { name: /^drag/i })).not.toBeInTheDocument();
  });
});
