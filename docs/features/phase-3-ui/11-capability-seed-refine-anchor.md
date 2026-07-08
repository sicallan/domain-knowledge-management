# Feature 11 — Capability model: LLM-seed → user-refine → anchor

> Tracking issues: **[#91](https://github.com/sicallan/domain-knowledge-management/issues/91) (data
> track)** and **[#92](https://github.com/sicallan/domain-knowledge-management/issues/92) (UI track,
> depends on #91)**. This doc is the spec; the work is built in later PRs. The blocking decision —
> the reference-spine level boundary ([ADR-0010](../../adr/0010-reference-spine-level-boundary.md),
> §6) — was **ratified 2026-07-08**; the UI behaviour was pinned down in the same design review
> (§5, §9). Extends
> [Feature 08 — Business-Architecture Lens](08-business-architecture-lens.md) and
> [ADR-0009](../../adr/0009-business-architecture-classification.md).

## 1. Feature

- **Name**: **Seed → Refine → Anchor** — three linked capabilities that turn the business-capability
  model from *hand-authored only* into a **guided starter you can steer**:
  1. **Seed** — ask the LLM (behind the gateway) to generate a starter capability model for a
     named business/domain (e.g. *"mid-to-large asset manager, incl. stewardship & ESG"*), producing
     a curated `ReferenceCapability` spine of **L1 domains → L2 capabilities → L3 functions** — the
     shape the [Capability grid](../../../apps/knowledge-studio/src/business-architecture/CapabilityGrid.tsx)
     already renders.
  2. **Refine** — the user edits that seed in the UI (rename / add / remove / re-parent / re-level
     nodes; accept-all) **before** documents are processed, so the target model is *theirs*.
  3. **Anchor** — when documents are processed, the existing `classify-architecture` pass
     [anchors extracted raw `BusinessCapability` entries to the refined **L2/L3** nodes], and genuinely
     new detail lands as **L4 activities** (evidence) beneath them.
- **Plan step**: extends the L2 realisation / EA-lens workstream (plan Phase 3) and feeds Phase 4's
  agentic analysis. It is the "get a view of the business from the LLM as a starter, then anchor what
  we find to it" idea.
- **Specs/ADRs**: [ADR-0009](../../adr/0009-business-architecture-classification.md) (curated spine +
  materialised classification, projected); [ADR-0008](../../adr/0008-projection-first-vs-synthesis.md)
  (projection-first); **[ADR-0010](../../adr/0010-reference-spine-level-boundary.md)** (spine level
  boundary — §6, **Accepted**). LLM work sits behind the
  **LLM gateway** (deferred provider, per CLAUDE.md); the golden/seed test auto-skips without a key.

## 2. Summary & scope

Today the curated spine (`ReferenceCapability`) is **hand-authored** and **levels 1–2 only**; L3
functions and L4 activities are *classified evidence*, never curated
([reference-capability.schema.json:12-17](../../../schemas/inventory/L1/reference-capability.schema.json)).
The poster/target model the user wants, however, is authored **down to L3 functions before any
document exists**. So the seed must be able to produce, and the user to refine, an **L3 tier**.

> **The pivot (why this doesn't just violate ADR-0009).** ADR-0009 kept reference = *authored
> target* (L1/L2) and classified = *evidenced reality* (L3/L4). This feature keeps that
> **target-vs-evidence** distinction but moves the boundary: the **authored target** now extends to
> **L3 functions** (seeded + refined), while **evidence** is extracted raw capabilities *mapped onto*
> those L3 nodes plus **L4 activities** discovered in documents. Reference answers *"what should this
> business do?"*; evidence answers *"what do the documents show it doing, and where does that land?"*.

**In scope**
- **Schema**: raise `ReferenceCapability.level` max **2 → 3** (L3 = curated *function*); add a
  `provenance`/`origin` marker distinguishing **seeded** (LLM) from **hand-authored** and **accepted**
  (user-confirmed) nodes, so refinement is auditable. Additive only (OCP) — existing L1/L2 spines
  stay valid.
- **Seed generator** (`modules/…`, Python or TS behind the LLM gateway): prompt → validated
  `ReferenceCapability` JSONL (schema-checked), emitting evidence/provenance = *seeded*. Golden-dataset
  test on a fixed prompt (auto-skips without `ANTHROPIC_API_KEY`); deterministic fake for CI.
- **Refine API**: gateway mutations to edit the spine (rename/add/remove/re-parent/re-level/accept),
  each a versioned, evidenced change (bi-temporal `validFrom`/`lifecycle_status`).
- **Anchor**: extend `classify-architecture` so extracted raw capabilities target the **refined L3
  functions** (not only L2), with new detail placed as L4 activities; unplaceable → unclassified
  bucket (unchanged honesty).
- **UI**: a **refine editor** on the Capability grid — inline edit + accept/reject on tiles; a "Seed
  a model…" entry; the grid already renders the L1→L2→L3 result.

**Out of scope (this feature)**: multi-framework merge/import (BIZBOK/APQC packs), auto-suggested
re-parenting from evidence, and the raw-lens `level`-authoritative rework (tracked separately — the
raw Capability Map still builds its tree from `parentCapability`, with `level` inert).

## 3. The workflow

```
                 ┌── Seed ──┐        ┌── Refine ──┐        ┌──────── Anchor ────────┐
  "asset manager,│  LLM →   │ curated│  user edits │ steered│ classify-architecture  │
   incl. ESG"  → │ L1/L2/L3 │ spine  │  the spine  │ target │ maps extracted caps →  │
                 │  JSONL   │ (seeded)│ (accepted) │  model │ L3 functions; new = L4 │
                 └──────────┘        └────────────┘        └────────────────────────┘
                        ▲ schema-validated            ▲ versioned, evidenced   ▲ existing pass, extended
```

- **Seed** is a *proposal*, not truth — every seeded node is marked `seeded` + carries the prompt as
  provenance, so nothing is asserted as fact until the user accepts (or a document evidences it).
- **Refine** is the human-in-the-loop step the user asked for: the model is theirs before ingestion.
- **Anchor** reuses the shipped projector/pass; the only change is that L3 targets now exist to
  anchor *to*.

## 4. Backend

- `ReferenceCapability` schema bump (level max 3, `provenance`); migration is additive — no rewrite.
- `capability-seed` generator behind the LLM gateway → intermediate JSONL → the existing loader
  (extract-once/load-many). Emits provenance = seeded; validated against the schema before load.
- Gateway: `seedCapabilityModel(prompt)`, `refineCapability(...)`, `acceptCapability(id)` mutations
  (each evidenced + versioned). The `businessArchitecture` projection is unchanged — it already walks
  reference + classified nodes; it will simply now include curated L3s.
- `classify-architecture`: allow an extracted capability's placement target to be an L3 function;
  place newly-discovered sub-detail as L4 activities. Rejected/unclassified buckets unchanged.
  **Anchor gate (decided)**: the pass anchors to **any spine node** — seeded-but-unaccepted included.
  Acceptance is a curation axis, not a pipeline gate: the unclassified bucket doesn't balloon behind
  a review backlog, and a seeded node that attracts evidence becomes a strong *accept me* signal
  (surfaced in the UI, §5).

## 5. UI — interaction model (decided, design review 2026-07-08)

- **✎ Refine mode toggle**, next to the Outline / Block / Grid mode switch. The grid is **read-only
  by default** (it keeps reading as a finished poster); entering Refine mode lights up per-tile
  affordances — rename inline, add child, remove, move, accept. Clean consume-vs-edit separation,
  easy to test, and gateable by permission later.
- **Re-parenting — both mechanics, day one**, driving the same `refineCapability` re-parent mutation:
  - **"Move to…"** on the tile's ⋯ menu → searchable, **level-aware** parent picker (the
    keyboard-accessible, trivially-testable path);
  - **drag-and-drop** of tiles between columns / onto parents, with level-valid drop targets (the
    pointer path). DnD library choice needs a mini-ADR (dnd-kit is the likely candidate alongside
    shadcn/Radix).
  - *Implementation note (#92):* Move… ships as a **direct tile button**, not a ⋯ menu — it is the
    only menu-worthy action so far and the studio carries no dropdown-menu dependency; fold it into
    a ⋯ menu when a second action (e.g. re-level) needs one. DnD landed as
    [ADR-0011](../../adr/0011-dnd-library.md) (dnd-kit, as anticipated).
- **Accept flow**: per-tile ✓ accept plus a toolbar **"Accept all (N)"**. **No cascade** — accepting
  a parent does not accept its children; every node the user vouches for was actually looked at (or
  knowingly bulk-accepted). Accept-all iterates the per-node mutation.
- **Seeded-vs-accepted styling**: seeded-but-unaccepted tiles read visually distinct (e.g. dashed
  ring) from accepted/evidenced ones. *Seeded + evidenced* (evidence anchored to a not-yet-accepted
  node — see §4) is surfaced as a strong accept cue.
- **Seed** entry: an **empty-state CTA** *and* a toolbar action ("Seed a model…" → prompt dialog →
  seeded spine appears flagged *awaiting acceptance*). Re-seeding over an existing spine is an
  **additive merge** (§9) — the dialog copy must say so.
- The grid, outline, and block modes all render the refined spine unchanged (they already consume the
  same `BusinessArchitectureView`).

## 6. Key decision — ADR-0010 (spine level boundary) — **decided: (a), ratified 2026-07-08**

The two options considered:

- **(a) Raise the reference spine to L3 (adopted).** Curated/seeded functions are first-class
  `ReferenceCapability` nodes (level ≤ 3). Matches the user's intent ("anchor to L2 **and** L3"),
  matches the poster (L3 is part of the target model), and gives classification real L3 targets.
  Cost: widens ADR-0009's reference/evidence boundary (mitigated by the target-vs-evidence framing in
  §2) and adds a curated tier to keep tidy.
- **(b) Keep L3 evidence-only.** Seed produces L1/L2; L3 emerges purely from classification.
  Cheaper, preserves ADR-0009 verbatim — but the user can't author/refine the L3 target, which is the
  point of the request. **Rejected.**

**Outcome: (a)**, ratified as [ADR-0010](../../adr/0010-reference-spine-level-boundary.md)
(**Accepted**, 2026-07-08), superseding ADR-0009's level-boundary clause only.

## 7. TDD / tests (write first)

- Schema-validation tests for `ReferenceCapability` level 3 + `provenance` (valid/invalid cases)
  **before** the schema change.
- Seed generator: golden-dataset test (fixed prompt → shape assertions; auto-skips without key) +
  deterministic fake for CI; JSONL-validation contract test.
- Anchor: projector/pass tests that an extracted capability anchors to an L3 function and new detail
  becomes an L4 activity; unplaceable → unclassified.
- UI: refine-editor component tests (rename/add/remove/accept), seeded-vs-accepted styling, axe
  baseline; integration test over MSW (seed → refine → grid reflects it).

## 8. OCP

New provenance value + new mutations + a seed *loader source* are **extension points**, not
modifications: the projection, grid, and buckets are untouched; the schema evolves additively; the
seed generator is one more thing that emits canonical JSONL. No existing test should need rewriting
beyond the additive schema cases.

## 9. Resolved questions (design review with maintainer, 2026-07-08)

- **Filing/slicing**: **two issues** —
  [#91](https://github.com/sicallan/domain-knowledge-management/issues/91) (data track: schema, seed
  generator, mutations, anchor) and
  [#92](https://github.com/sicallan/domain-knowledge-management/issues/92) (UI track: Refine mode,
  picker + DnD, accept flow, seed dialog; depends on #91's gateway contract). Matches the Phase 3
  data/UI track split; the day-one drag-and-drop commitment makes the UI slice big enough to stand
  alone.
- **Provenance on accept**: keep `provenance: seeded` forever; acceptance flips a separate
  **`accepted`** lifecycle flag (+ timestamp). The machine-suggestion origin is never erased —
  "show me everything the LLM proposed" keeps working after acceptance.
- **Re-seed**: **additive merge, never replace** — re-seeding proposes only nodes not already present
  (name/parent match); user edits and accepted nodes are never touched; new proposals arrive as
  *seeded, awaiting acceptance*. No destructive path exists.
- **Anchor gate** (raised during review): anchor to **any spine node**, seeded-unaccepted included —
  recorded in §4.
- **Accept cascade** (raised during review): **none** — per-node accept + bulk "Accept all"; a
  parent's acceptance never implies its children's — recorded in §5.
