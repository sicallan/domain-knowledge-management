import { describe, expect, it } from "vitest";
import { canDropOn, dropToReparent } from "../src/business-architecture/dnd";
import type { BusinessArchitectureNode } from "../src/business-architecture/useBusinessArchitecture";

/**
 * The drag-and-drop re-parenting seam (Feature 11, #92 — spec §5): drop-target validity is
 * **level-aware** (a tile may only land on a curated parent exactly one level above — the same
 * rule the picker and the gateway enforce), and a valid drop resolves to the same
 * `{node, parent}` pair the REPARENT mutation takes. Pure functions — the DndContext wiring
 * feeds them `active`/`over` data; jsdom never has to simulate pointer gestures.
 */

const node = (overrides: Partial<BusinessArchitectureNode>): BusinessArchitectureNode => ({
  id: "n1",
  name: "Node",
  level: 2,
  origin: "reference",
  descendantCount: 0,
  ...overrides,
});

const domain = node({ id: "d1", name: "Risk & Compliance", level: 1 });
const capability = node({ id: "c1", name: "Trading & Execution", level: 2 });
const otherCapability = node({ id: "c2", name: "Compliance", level: 2 });
const fn = node({ id: "f1", name: "Regulatory Monitoring", level: 3 });
const classified = node({ id: "x1", name: "Authorisation", level: 3, origin: "classified" });

describe("canDropOn", () => {
  it("allows a drop only on a curated parent exactly one level above", () => {
    expect(canDropOn(capability, domain)).toBe(true); // L2 → L1
    expect(canDropOn(fn, otherCapability)).toBe(true); // L3 → L2
    expect(canDropOn(fn, domain)).toBe(false); // L3 → L1 skips a level
    expect(canDropOn(capability, otherCapability)).toBe(false); // sibling level
    expect(canDropOn(domain, capability)).toBe(false); // upside down
  });

  it("rejects classified evidence on either side and self-drops", () => {
    expect(canDropOn(classified, otherCapability)).toBe(false); // evidence is not curated
    expect(canDropOn(fn, { ...otherCapability, origin: "classified" })).toBe(false);
    expect(canDropOn(capability, capability)).toBe(false);
  });
});

describe("dropToReparent", () => {
  const entry = (n: BusinessArchitectureNode) => ({ data: { current: { node: n } } });

  it("resolves a valid drop to the REPARENT pair", () => {
    expect(dropToReparent(entry(capability), entry(domain))).toEqual({
      node: capability,
      parent: domain,
    });
  });

  it("returns null when there is no target or the drop is level-invalid", () => {
    expect(dropToReparent(entry(capability), null)).toBeNull();
    expect(dropToReparent(entry(fn), entry(domain))).toBeNull();
    expect(dropToReparent({ data: { current: undefined } }, entry(domain))).toBeNull();
  });
});
