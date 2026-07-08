import type { SeededBackend } from "@dkm/api-gateway";
import { seedInMemoryGraph } from "@dkm/api-gateway";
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
 * The "Seed a model…" entry (Feature 11, #92 — spec §5): a toolbar action on the EA lens *and* an
 * empty-state CTA, both opening a prompt dialog that drives the gateway's `seedCapabilityModel`
 * mutation. Exercised over MSW running the real gateway schema + refinement service on a **fresh
 * backend per test**, so seeding one test's spine never bleeds into the next.
 */
describe("CapabilityMapScreen — Seed a model…", () => {
  beforeAll(() => mockServer.listen({ onUnhandledRequest: "bypass" }));
  afterEach(() => mockServer.resetHandlers());
  afterAll(() => mockServer.close());

  /** Point MSW at a fresh, test-local backend (the real schema over the real demo seed). */
  const useFreshBackend = async (): Promise<SeededBackend> => {
    const backend = await seedInMemoryGraph();
    mockServer.use(createBackendHandler(() => backend));
    return backend;
  };

  /** A backend whose spine has been retired — the "no model yet" world before any seed. */
  const useEmptyBackend = async (): Promise<SeededBackend> => {
    const backend = await seedInMemoryGraph();
    for (const node of await backend.graph.findByType("ReferenceCapability")) {
      await backend.graph.deleteNode(node.id);
    }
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

  const openDialog = async () => {
    await userEvent.click(await screen.findByRole("button", { name: /seed a model/i }));
    return screen.getByRole("dialog", { name: /seed a model/i });
  };

  it("opens a prompt dialog from the toolbar, with additive-merge copy", async () => {
    await useFreshBackend();
    renderScreen();
    await switchToEA();
    const dialog = await openDialog();
    // The prompt field for the business description…
    expect(within(dialog).getByRole("textbox", { name: /describe/i })).toBeInTheDocument();
    // …and the locked re-seed semantics, said out loud: additive merge, nothing overwritten.
    expect(dialog).toHaveTextContent(/additive/i);
    expect(dialog).toHaveTextContent(/never (touched|changed|overwritten)/i);
  });

  it("seeds a starter model and shows the new nodes as proposals in the grid", async () => {
    await useFreshBackend();
    renderScreen();
    await switchToEA();
    const dialog = await openDialog();

    await userEvent.type(
      within(dialog).getByRole("textbox", { name: /describe/i }),
      "mid-size asset manager, incl. stewardship",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: /seed/i }));

    // The additive-merge outcome is reported: what arrived vs what the spine already had.
    const status = await within(dialog).findByRole("status");
    expect(status).toHaveTextContent(/\d+ proposals? added/i);
    expect(status).toHaveTextContent(/\d+ already present/i);
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));

    // The seeded spine renders flagged awaiting acceptance (grid mode).
    await userEvent.click(await screen.findByRole("button", { name: /capability grid/i }));
    const grid = await screen.findByRole("list", {
      name: "Business-architecture capability grid",
    });
    await waitFor(() => {
      // A domain the curated spine did not have arrives as a proposal…
      const banner = within(grid).getByText("Client & Distribution").closest("div");
      expect(banner).toHaveTextContent(/proposed/i);
    });
    // …as does a seeded L3 function beneath a seeded capability.
    expect(within(grid).getByText("Performance Reporting").closest("li")).toHaveTextContent(
      /proposed/i,
    );
    // A domain the spine already had is skipped by the merge — it stays unflagged.
    expect(within(grid).getByText("Investment Management").closest("div")).not.toHaveTextContent(
      /proposed/i,
    );
  });

  it("offers the seed CTA from the empty state and fills the model in", async () => {
    await useEmptyBackend();
    renderScreen();
    await switchToEA();

    // No spine at all: the empty state carries the CTA rather than a dead end.
    const dialog = await openDialog();
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: /describe/i }),
      "asset manager",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: /seed/i }));
    await within(dialog).findByRole("status");
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));

    // The seeded spine replaces the empty state entirely — every domain a proposal.
    await userEvent.click(await screen.findByRole("button", { name: /capability grid/i }));
    const grid = await screen.findByRole("list", {
      name: "Business-architecture capability grid",
    });
    expect(within(grid).getByText("Client & Distribution").closest("div")).toHaveTextContent(
      /proposed/i,
    );
  });

  it("cancels without seeding", async () => {
    await useFreshBackend();
    renderScreen();
    await switchToEA();
    const dialog = await openDialog();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: /seed a model/i })).not.toBeInTheDocument();
    // Nothing was written: no proposals appear in the model.
    await userEvent.click(await screen.findByRole("button", { name: /capability grid/i }));
    const grid = await screen.findByRole("list", {
      name: "Business-architecture capability grid",
    });
    expect(within(grid).queryByText("Client & Distribution")).not.toBeInTheDocument();
    expect(dialog).not.toBeInTheDocument();
  });

  it("passes an axe accessibility baseline with the dialog open", async () => {
    await useFreshBackend();
    const { baseElement } = renderScreen();
    await switchToEA();
    await openDialog();
    expect(await axe(baseElement, AXE_OPTIONS)).toHaveNoViolations();
  });
});
