# ADR-0010 — Reference-spine level boundary: raise the curated spine to L3 (authored target), keep L4 evidence-only

- **Status**: Accepted
- **Date**: 2026-07-07 (proposed) · 2026-07-08 (ratified)
- **Deciders**: Platform architecture (maintainer ratified after review, design-review session)
- **Related**: [ADR-0009](./0009-business-architecture-classification.md) (this **supersedes its
  level-boundary clause only** — decision point #2, "curating down to L2"; everything else in 0009
  stands), [ADR-0008](./0008-projection-first-vs-synthesis.md) (projection-first; unaffected),
  [Feature 11 — Capability seed → refine → anchor](../features/phase-3-ui/11-capability-seed-refine-anchor.md)
  (the feature this decision unblocks, §6), the Capability grid
  ([CapabilityGrid.tsx](../../apps/knowledge-studio/src/business-architecture/CapabilityGrid.tsx)),
  [reference-capability.schema.json:12-17](../../schemas/inventory/L1/reference-capability.schema.json)
  (the `level` constraint this changes)

## Context

[ADR-0009](./0009-business-architecture-classification.md) established the business-architecture lens
as a **curated reference spine** (`ReferenceCapability`) plus a **materialised LLM classification pass**,
projected into a tree. It deliberately fixed the curated spine at **levels 1–2 only** (enterprise
domain → capability) and left **L3 functions and L4 activities emergent** — classified raw
`BusinessCapability` evidence, never authored reference nodes. The stated reason (0009 decision #2):
"the disease we cure is synonym sprawl and inconsistent structure; an emergent L2 tier reintroduces
exactly that one level down. L3/L4 stay emergent (genuinely corpus-specific leaves)." The schema
encodes this as `ReferenceCapability.level` `maximum: 2`.

[Feature 11 (seed → refine → anchor)](../features/phase-3-ui/11-capability-seed-refine-anchor.md)
changes the premise 0009 was decided under. The user wants to **author the target model — down to L3
functions — *before* any document is ingested**: ask the LLM to seed an L1/L2/L3 spine for a named
business, refine it by hand (rename / add / remove / re-parent / re-level / accept), and only then
process documents that anchor extracted raw capabilities onto those L2/L3 targets, with genuinely new
detail landing as L4 activities. This is the shape the [Capability grid](../../apps/knowledge-studio/src/business-architecture/CapabilityGrid.tsx)
already renders (L1 banner → L2 columns → L3 cells).

Under 0009 as written, L3 cannot be an *authored target* — it only exists once documents evidence it
and the classifier places it. So the seed/refine workflow has nothing to seed or refine at L3, and
"anchor to L2 **and** L3" has no L3 nodes to anchor *to*. The design question: does raising the
curated spine to L3 violate the discipline 0009 protects, or does it move a boundary while keeping the
principle?

**The reframing.** 0009's real invariant is not the number 2 — it is the **target-vs-evidence**
separation: *reference* answers "what should this business do?" (authored, cites a framework);
*evidence* answers "what do the documents show it doing?" (extracted, source-provenanced); and the two
strata are never silently merged. The concern behind "L3/L4 stay emergent" was that an emergent tier
reintroduces synonym sprawl. But a **curated, refined** L3 tier is the opposite of emergent — it is
authored and human-approved, so it does not reintroduce sprawl; it *pre-empts* it by giving
classification a clean target to snap L3-ish evidence onto instead of minting a new near-synonym root.
The boundary can therefore move from "L2 | L3" to "L3 | L4" without breaking the invariant: authored
target now reaches L3; evidence remains everything mapped onto the spine plus L4 activities discovered
in documents.

## Decision

Adopt **option (a): raise the curated reference spine to L3.** Specifically:

1. **`ReferenceCapability.level` max 2 → 3.** L3 = a curated **function** (authored or seeded), a
   first-class reference node with a `parent` L2 capability. Additive schema change (OCP) — every
   existing L1/L2 spine stays valid; nothing is rewritten. L4 activities remain **evidence-only**
   (classified, never curated) — the boundary moves one level, it does not dissolve.

2. **Add a `provenance` / `origin` marker to `ReferenceCapability`** distinguishing **`seeded`**
   (LLM-proposed, awaiting acceptance), **`authored`** (hand-curated, cites a framework as today), and
   an **`accepted`** signal for a seeded node the user has confirmed. A seeded node is a *proposal*,
   not asserted truth, until accepted or independently evidenced — so refinement stays auditable and
   the ledger stays honest about what began as a machine suggestion. (Decided at ratification,
   2026-07-08: accepting keeps `provenance: seeded` and flips an `accepted` lifecycle flag rather
   than rewriting provenance to `authored` — it preserves that the node started as a suggestion.)

3. **Supersede ADR-0009 decision point #2 (the level-boundary clause) only.** Every other part of 0009
   stands unchanged: layer-alongside-never-rewrite, materialise-classifications-not-a-tree, the
   deterministic projection, the explicit batch pass, the lens toggle, correction-by-JSONL-first. The
   classification pass is *extended* (an extracted capability's placement target may now be a curated
   L3 function; new sub-detail becomes an L4 activity; unplaceable → unclassified bucket, unchanged),
   not redesigned.

**Rejected — option (b): keep L3 evidence-only.** Seed produces L1/L2 only; L3 emerges purely from
classification. Cheaper and preserves 0009 verbatim, but the user cannot author or refine the L3
target — which *is* the request. The seed/refine step would be hollow at exactly the tier the poster
model treats as part of the target. Not adopted.

## Consequences

- **The target-vs-evidence separation is preserved, at a new boundary.** Three separately-provenanced
  strata remain, exactly as 0009 promised: authored/seeded reference spine (now L1–L3), extracted raw
  capabilities (evidence), and classifications (LLM opinions mapping evidence onto the spine). L4
  activities are evidence, not reference. No stratum is silently overwritten.
- **Sprawl is pre-empted, not reintroduced.** A curated+accepted L3 tier gives classification a clean
  target to anchor to, so L3-level evidence lands on an approved function instead of spawning a new
  near-synonym root — the same cure 0009 applied at L2, extended one level.
- **The seed/refine/anchor workflow becomes buildable.** There is now an L3 target to seed, refine,
  and anchor to; the grid/outline/block renderers consume the same projected view unchanged.
- **A new provenance dimension to keep tidy.** `seeded` vs `authored` vs `accepted` must be surfaced in
  the UI (seeded-but-unaccepted tiles read visually distinct) and respected by any "trust" logic.
  Additive, but it is a real new axis on the reference entity.
- **Cost: a curated L3 tier to maintain.** We now own an opinionated function tier, not just
  domains+capabilities. Mitigated because it is seeded (LLM starter) and refined (human-steered)
  rather than authored cold, and because re-seeding is proposed to merge additively, never clobbering
  user edits (Feature 11 §9).
- **Reproducibility unchanged in kind.** The spine (now through L3) is fixed authored/accepted data;
  only L4 activity assignments and unplaced-evidence classifications vary run-to-run — the navigation
  skeleton is stable, one level deeper than before.
- **OCP honoured.** Schema evolves additively (level max widened, `provenance` added); the seed
  generator is one more loader source emitting canonical JSONL; the classification pass gains an L3
  target option; the projection, grid, and buckets are untouched. No existing test should need
  rewriting beyond the additive schema cases.
