import { type ExecutionResult, graphql } from "graphql";
import { beforeEach, describe, expect, it } from "vitest";
import { createGraphQLContext } from "../src/context";
import { schema } from "../src/schema";
import { seedInMemoryGraph, SPINE_JSONL_PATH, type SeededBackend } from "../src/seed";

/**
 * Feature 11 (#91) — the gateway's first write surface: `seedCapabilityModel` /
 * `refineCapability` / `acceptCapability`, the contract the Refine UI (#92) drives.
 * Executed through the real `graphql()` executor over a freshly seeded in-memory backend
 * (the curated spine only), writing through the injected refinement service — the same
 * port-and-adapter staging as the read path, with the deterministic `FakeCapabilitySeeder`
 * standing in for the LLM (CI needs no key; the real seeder is the Python CLI leg).
 *
 * The locked design decisions under test (design review 2026-07-08):
 *  - re-seed is an additive merge (name+parent match skipped; user edits never clobbered);
 *  - acceptance flips a separate `accepted` flag — provenance stays `seeded` forever;
 *  - accept has no cascade;
 *  - every refinement is versioned (patch bump) and evidenced (user-refinement evidence);
 *  - REMOVE is a soft retire that drops the node from the projected view.
 */

let backend: SeededBackend;

interface EntryShape {
  id: string;
  version: string;
  lifecycleStatus: string;
  updatedAt: string | null;
  data: Record<string, unknown>;
}

async function run<T>(source: string, variableValues?: Record<string, unknown>): Promise<T> {
  const result: ExecutionResult = await graphql({
    schema,
    source,
    contextValue: createGraphQLContext(backend),
    variableValues,
  });
  expect(result.errors).toBeUndefined();
  return result.data as unknown as T;
}

async function runExpectingError(
  source: string,
  variableValues?: Record<string, unknown>,
): Promise<string> {
  const result: ExecutionResult = await graphql({
    schema,
    source,
    contextValue: createGraphQLContext(backend),
    variableValues,
  });
  expect(result.errors).toBeDefined();
  return result.errors![0]!.message;
}

const SEED = `mutation ($prompt: String!) {
  seedCapabilityModel(prompt: $prompt) {
    created { id version lifecycleStatus updatedAt data }
    skipped
  }
}`;

const REFINE = `mutation ($input: RefineCapabilityInput!) {
  refineCapability(input: $input) { id version lifecycleStatus updatedAt data }
}`;

const ACCEPT = `mutation ($id: ID!) {
  acceptCapability(id: $id) { id version lifecycleStatus updatedAt data }
}`;

type SeedResult = { seedCapabilityModel: { created: EntryShape[]; skipped: number } };
type RefineResult = { refineCapability: EntryShape };
type AcceptResult = { acceptCapability: EntryShape };

async function seedStarter(): Promise<SeedResult["seedCapabilityModel"]> {
  const result = await run<SeedResult>(SEED, { prompt: "mid-to-large asset manager" });
  return result.seedCapabilityModel;
}

function createdByName(seeded: { created: EntryShape[] }, name: string): EntryShape {
  const match = seeded.created.find((entry) => entry.data.name === name);
  expect(match, `expected the seed to create “${name}”`).toBeDefined();
  return match!;
}

/** Flatten the businessArchitecture view into name → node. */
async function viewByName(): Promise<Map<string, Record<string, unknown>>> {
  type Node = { name: string; [key: string]: unknown; children: Node[] };
  const { businessArchitecture } = await run<{ businessArchitecture: { domains: Node[] } }>(
    `{ businessArchitecture { domains { name level origin provenance accepted children {
        name level origin provenance accepted children {
          name level origin provenance accepted children { name level origin } } } } } }`,
  );
  const out = new Map<string, Record<string, unknown>>();
  const walk = (node: Node) => {
    out.set(node.name, node);
    (node.children ?? []).forEach(walk);
  };
  businessArchitecture.domains.forEach(walk);
  return out;
}

beforeEach(async () => {
  // The curated spine only — a fast, write-isolated backend per test.
  backend = await seedInMemoryGraph({ jsonlPaths: [SPINE_JSONL_PATH] });
  expect(backend.loadResult.failed).toBe(0);
});

describe("seedCapabilityModel", () => {
  it("creates seeded nodes awaiting acceptance and skips what the spine already has", async () => {
    const seeded = await seedStarter();

    expect(seeded.created.length).toBeGreaterThan(0);
    // The demo spine already has "Investment Management" & "Risk & Compliance" L1 domains —
    // the additive merge must skip them (name + parent match), not clobber them.
    expect(seeded.skipped).toBeGreaterThanOrEqual(2);
    const names = seeded.created.map((entry) => entry.data.name);
    expect(names).not.toContain("Investment Management");
    expect(names).not.toContain("Risk & Compliance");

    for (const entry of seeded.created) {
      expect(entry.data.provenance).toBe("seeded");
      expect(entry.data.framework).toBe("custom");
      expect(entry.data.accepted).toBeUndefined();
      expect(entry.version).toBe("1.0.0");
      expect(entry.lifecycleStatus).toBe("active");
    }
  });

  it("re-seeding is an additive no-op when nothing new is proposed", async () => {
    const first = await seedStarter();
    const second = await seedStarter();
    expect(second.created).toEqual([]);
    expect(second.skipped).toBe(first.created.length + first.skipped);
  });

  it("projects the seeded L1→L2→L3 chain as reference nodes with provenance", async () => {
    const seeded = await seedStarter();
    const rebalancing = createdByName(seeded, "Rebalancing");
    expect(rebalancing.data.level).toBe(3);

    const view = await viewByName();
    expect(view.get("Rebalancing")).toMatchObject({
      level: 3,
      origin: "reference",
      provenance: "seeded",
    });
    // Seeded onto the *existing* demo-spine domain by name — the merge is a true merge.
    expect(view.get("Investment Management")?.provenance).toBeNull();
  });

  it("never clobbers a user edit: a renamed node survives a re-seed untouched", async () => {
    const seeded = await seedStarter();
    const rebalancing = createdByName(seeded, "Rebalancing");

    await run<RefineResult>(REFINE, {
      input: { action: "RENAME", id: rebalancing.id, name: "Portfolio Rebalancing" },
    });
    const reseeded = await seedStarter();

    // The proposal returns under its original name as a NEW node with a distinct id…
    const reproposed = createdByName(reseeded, "Rebalancing");
    expect(reproposed.id).not.toBe(rebalancing.id);
    // …and the user's renamed node is untouched.
    const view = await viewByName();
    expect(view.get("Portfolio Rebalancing")).toBeDefined();
  });
});

describe("refineCapability", () => {
  it("RENAME updates the name as a versioned, evidenced change", async () => {
    const seeded = await seedStarter();
    const target = createdByName(seeded, "Rebalancing");

    const { refineCapability: renamed } = await run<RefineResult>(REFINE, {
      input: { action: "RENAME", id: target.id, name: "Portfolio Rebalancing" },
    });

    expect(renamed.data.name).toBe("Portfolio Rebalancing");
    expect(renamed.version).toBe("1.0.1"); // patch bump — the change is versioned
    expect(renamed.updatedAt).toBeTruthy();
    const evidence = renamed.data.evidencedBy as { source: string; location: string }[];
    expect(evidence.at(-1)).toMatchObject({ source: "user-refinement" });
    // Origin is never rewritten by an edit.
    expect(renamed.data.provenance).toBe("seeded");
  });

  it("RENAME of a parent keeps its children attached (denormalised name refs written through)", async () => {
    // "Investment Management" is an L1 in the demo spine with curated L2 children that
    // reference it *by name* — the spine convention. Renaming the parent must rewrite those
    // child refs, or the projection silently promotes every child to a root.
    const spine = await backend.graph.findByType("ReferenceCapability");
    const domain = spine.find((entry) => entry.name === "Investment Management")!;

    await run<RefineResult>(REFINE, {
      input: { action: "RENAME", id: domain.id, name: "Investments" },
    });

    const view = await viewByName();
    const renamed = view.get("Investments") as { children?: { name: string }[] } | undefined;
    expect(renamed).toBeDefined();
    expect((renamed!.children ?? []).map((child) => child.name)).toContain("Trading & Execution");

    // The child entry's denormalised ref now names the new parent.
    const child = spine.find((entry) => entry.name === "Trading & Execution")!;
    expect((await backend.graph.getNode(child.id))?.parent).toBe("Investments");
  });

  it("RENAME of a parent keeps classified placements anchored (assignedParent written through)", async () => {
    // CapabilityClassification judgments also declare their parent by *name* (the demo stub
    // places "Authorisation" under "Trading & Execution"), so the rename must write through
    // to them too — otherwise every placed capability beneath falls into `unclassified`.
    backend = await seedInMemoryGraph(); // full demo: spine + extractions + classifications
    const spine = await backend.graph.findByType("ReferenceCapability");
    const column = spine.find((entry) => entry.name === "Trading & Execution")!;

    await run<RefineResult>(REFINE, {
      input: { action: "RENAME", id: column.id, name: "Trade Execution" },
    });

    const view = await viewByName();
    const renamed = view.get("Trade Execution") as { children?: { name: string }[] } | undefined;
    expect(renamed).toBeDefined();
    expect((renamed!.children ?? []).map((child) => child.name)).toContain("Authorisation");
    expect((await backend.graph.getNode("cls-authorisation"))?.assignedParent).toBe(
      "Trade Execution",
    );
  });

  it("REPARENT moves a node to a level-appropriate parent (both picker and DnD drive this)", async () => {
    const seeded = await seedStarter();
    const target = createdByName(seeded, "Rebalancing"); // L3 under Portfolio Management

    const { refineCapability: moved } = await run<RefineResult>(REFINE, {
      input: { action: "REPARENT", id: target.id, parent: "Investment Research" },
    });
    expect(moved.data.parent).toBe("Investment Research");

    const view = await viewByName();
    expect(view.get("Rebalancing")).toBeDefined();
  });

  it("REPARENT rejects a target that is not exactly one level above", async () => {
    const seeded = await seedStarter();
    const target = createdByName(seeded, "Rebalancing"); // L3

    const message = await runExpectingError(REFINE, {
      input: { action: "REPARENT", id: target.id, parent: "Client & Distribution" }, // an L1
    });
    expect(message).toMatch(/level/i);
  });

  it("RELEVEL enforces the curated 1–3 range (L4 is evidence, never curated)", async () => {
    const seeded = await seedStarter();
    const target = createdByName(seeded, "Rebalancing");

    const message = await runExpectingError(REFINE, {
      input: { action: "RELEVEL", id: target.id, level: 4 },
    });
    expect(message).toMatch(/level/i);

    const { refineCapability: relevelled } = await run<RefineResult>(REFINE, {
      input: { action: "RELEVEL", id: target.id, level: 2 },
    });
    expect(relevelled.data.level).toBe(2);
  });

  it("ADD creates a hand-authored node under a level-appropriate parent", async () => {
    // "Portfolio Management" is an L2 in the demo spine itself — no seed needed for ADD.

    const { refineCapability: added } = await run<RefineResult>(REFINE, {
      input: { action: "ADD", name: "Manager Selection", level: 3, parent: "Portfolio Management" },
    });

    expect(added.data.provenance).toBe("authored");
    expect(added.data.level).toBe(3);
    expect(added.data.parent).toBe("Portfolio Management");
    expect((await viewByName()).get("Manager Selection")).toMatchObject({
      origin: "reference",
      provenance: "authored",
    });
  });

  it("REMOVE soft-retires the node and drops it from the projected view", async () => {
    const seeded = await seedStarter();
    const target = createdByName(seeded, "Regulatory Monitoring");

    const { refineCapability: removed } = await run<RefineResult>(REFINE, {
      input: { action: "REMOVE", id: target.id },
    });
    expect(removed.lifecycleStatus).toBe("retired");

    const view = await viewByName();
    expect(view.has("Regulatory Monitoring")).toBe(false);
  });

  it("rejects a refinement of a node that does not exist", async () => {
    const message = await runExpectingError(REFINE, {
      input: { action: "RENAME", id: "no-such-node", name: "X" },
    });
    expect(message).toMatch(/no-such-node/);
  });
});

describe("acceptCapability", () => {
  it("flips the accepted flag with a timestamp — provenance stays seeded forever", async () => {
    const seeded = await seedStarter();
    const target = createdByName(seeded, "Investment Research");

    const { acceptCapability: accepted } = await run<AcceptResult>(ACCEPT, { id: target.id });

    expect(accepted.data.accepted).toBe(true);
    expect(accepted.data.acceptedAt).toBeTruthy();
    expect(accepted.data.provenance).toBe("seeded"); // origin never erased on accept
    expect(accepted.version).toBe("1.0.1"); // versioned like any refinement
  });

  it("does not cascade: accepting a parent leaves its children unaccepted", async () => {
    const seeded = await seedStarter();
    const parent = createdByName(seeded, "Investment Research"); // L2
    createdByName(seeded, "Security Analysis"); // its L3 child

    await run<AcceptResult>(ACCEPT, { id: parent.id });

    const view = await viewByName();
    expect(view.get("Investment Research")?.accepted).toBe(true);
    expect(view.get("Security Analysis")?.accepted).toBeNull(); // still awaiting its own accept
  });

  it("rejects accepting a node that is not part of the spine", async () => {
    const message = await runExpectingError(ACCEPT, { id: "does-not-exist" });
    expect(message).toMatch(/does-not-exist/);
  });
});
