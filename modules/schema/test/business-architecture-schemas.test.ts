import { describe, expect, it } from "vitest";
import { loadModule, makeEntry } from "./helpers";

// Feature 08 (#86) scope addition — the Business-Architecture Lens (ADR-0009).
// Two additive L1 schemas underpin the lens; both are new files only, auto-discovered
// by the registry (the OCP point). These tests are written first and must pass once the
// two schema files exist.
//
//   ReferenceCapability      — the curated, versioned spine (L1 domain / L2 capability /
//                              L3 function — ADR-0010), authored or LLM-seeded +
//                              framework-attributed; NOT extracted evidence.
//   CapabilityClassification — one per raw BusinessCapability: places it under the spine
//                              (assignedLevel 2–4) or rejects it (with a reason). The
//                              materialised judgment the EA tree projects over.

const { registry, validator } = loadModule();

describe("Business-architecture schemas are auto-discovered (OCP)", () => {
  it("registers both new L1 types without any registry code change", () => {
    expect(registry.hasType("ReferenceCapability")).toBe(true);
    expect(registry.hasType("CapabilityClassification")).toBe(true);
    expect(registry.layerOf("ReferenceCapability")).toBe("L1");
    expect(registry.layerOf("CapabilityClassification")).toBe("L1");
  });
});

describe("ReferenceCapability schema validation", () => {
  it("accepts a valid L1 enterprise domain", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", { name: "Investment Management", level: 1, framework: "BIZBOK" }),
      "ReferenceCapability",
    );
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("accepts a valid L2 capability with a parent domain", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", {
        name: "Portfolio Management",
        level: 2,
        parent: "Investment Management",
        framework: "APQC",
      }),
      "ReferenceCapability",
    );
    expect(result.valid).toBe(true);
  });

  it("rejects a ReferenceCapability missing the required name", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", { level: 1, framework: "BIZBOK" }),
      "ReferenceCapability",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "required")).toBe(true);
  });

  it("rejects a ReferenceCapability missing the required level", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", { name: "Investment Management", framework: "BIZBOK" }),
      "ReferenceCapability",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "required")).toBe(true);
  });

  it("accepts a curated L3 function with a parent capability (ADR-0010)", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", {
        name: "Portfolio Construction",
        level: 3,
        parent: "Portfolio Management",
        framework: "BIZBOK",
      }),
      "ReferenceCapability",
    );
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("rejects a spine node below L3 — L4 activities are classified evidence, never curated", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", { name: "AGM Engagement", level: 4, framework: "BIZBOK" }),
      "ReferenceCapability",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "maximum")).toBe(true);
  });

  it("rejects an unknown framework", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", { name: "Investment Management", level: 1, framework: "MadeUp" }),
      "ReferenceCapability",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "enum")).toBe(true);
  });

  it("enforces the type const (rejects a wrong discriminator)", () => {
    const entry = makeEntry("ReferenceCapability", {
      name: "Investment Management",
      level: 1,
      framework: "BIZBOK",
      type: "BusinessCapability",
    });
    const result = validator.validate(entry, "ReferenceCapability");
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "const")).toBe(true);
  });
});

// Feature 11 (#91, ADR-0010) — seed → refine → anchor provenance. `provenance` distinguishes
// LLM-seeded proposals from hand-authored nodes; `accepted` is the separate user-confirmation
// lifecycle flag (provenance is never rewritten on accept). All additive: a spine written
// before Feature 11 (no provenance/accepted) must stay valid.
describe("ReferenceCapability seed/refine provenance (ADR-0010)", () => {
  it("accepts a seeded, not-yet-accepted proposal node", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", {
        name: "Trade Settlement",
        level: 3,
        parent: "Investment Operations",
        framework: "custom",
        provenance: "seeded",
      }),
      "ReferenceCapability",
    );
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("accepts an explicitly hand-authored node", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", {
        name: "Investment Management",
        level: 1,
        framework: "BIZBOK",
        provenance: "authored",
      }),
      "ReferenceCapability",
    );
    expect(result.valid).toBe(true);
  });

  it("rejects an unknown provenance value", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", {
        name: "Trade Settlement",
        level: 2,
        framework: "custom",
        provenance: "extracted",
      }),
      "ReferenceCapability",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "enum")).toBe(true);
  });

  it("accepts a seeded node the user has accepted (accepted flag + timestamp)", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", {
        name: "Trade Settlement",
        level: 3,
        parent: "Investment Operations",
        framework: "custom",
        provenance: "seeded",
        accepted: true,
        acceptedAt: "2026-07-08T12:00:00Z",
      }),
      "ReferenceCapability",
    );
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("rejects a non-boolean accepted flag", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", {
        name: "Trade Settlement",
        level: 2,
        framework: "custom",
        accepted: "yes",
      }),
      "ReferenceCapability",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "type")).toBe(true);
  });

  it("keeps pre-Feature-11 spines valid — provenance and accepted are optional (OCP)", () => {
    const result = validator.validate(
      makeEntry("ReferenceCapability", {
        name: "Strategic Management",
        level: 2,
        parent: "Strategy & Enterprise Governance",
        framework: "BIZBOK",
      }),
      "ReferenceCapability",
    );
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });
});

describe("CapabilityClassification schema validation", () => {
  it("accepts a valid 'placed' classification (an L4 activity under a capability)", () => {
    const result = validator.validate(
      makeEntry("CapabilityClassification", {
        subject: "bc-agm-engagement",
        disposition: "placed",
        assignedParent: "Stewardship",
        assignedLevel: 4,
        rationale: "AGM engagement is an activity carried out under Stewardship, not a capability.",
      }),
      "CapabilityClassification",
    );
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("accepts a valid 'rejected' classification with a reason", () => {
    const result = validator.validate(
      makeEntry("CapabilityClassification", {
        subject: "bc-vanguard-investor-choice",
        disposition: "rejected",
        rejectionReason: "generic-mention",
        rationale: "A vendor-branded programme name, not a capability of the business.",
      }),
      "CapabilityClassification",
    );
    expect(result.valid).toBe(true);
  });

  it("rejects a classification missing the required subject", () => {
    const result = validator.validate(
      makeEntry("CapabilityClassification", { disposition: "rejected", rationale: "x" }),
      "CapabilityClassification",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "required")).toBe(true);
  });

  it("rejects a classification missing the required rationale", () => {
    const result = validator.validate(
      makeEntry("CapabilityClassification", { subject: "bc-x", disposition: "placed", assignedLevel: 3 }),
      "CapabilityClassification",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "required")).toBe(true);
  });

  it("rejects an unknown disposition", () => {
    const result = validator.validate(
      makeEntry("CapabilityClassification", { subject: "bc-x", disposition: "maybe", rationale: "x" }),
      "CapabilityClassification",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "enum")).toBe(true);
  });

  it("rejects an unknown rejectionReason", () => {
    const result = validator.validate(
      makeEntry("CapabilityClassification", {
        subject: "bc-x",
        disposition: "rejected",
        rejectionReason: "dunno",
        rationale: "x",
      }),
      "CapabilityClassification",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "enum")).toBe(true);
  });

  it("rejects an assignedLevel outside the 2–4 tree range", () => {
    const result = validator.validate(
      makeEntry("CapabilityClassification", {
        subject: "bc-x",
        disposition: "placed",
        assignedParent: "Stewardship",
        assignedLevel: 5,
        rationale: "x",
      }),
      "CapabilityClassification",
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "maximum")).toBe(true);
  });

  it("enforces the type const (rejects a wrong discriminator)", () => {
    const entry = makeEntry("CapabilityClassification", {
      subject: "bc-x",
      disposition: "rejected",
      rationale: "x",
      type: "BusinessCapability",
    });
    const result = validator.validate(entry, "CapabilityClassification");
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.keyword === "const")).toBe(true);
  });
});
