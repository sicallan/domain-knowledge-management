import type { SeedCapabilityModelResult } from "../refinement";
import { builder } from "./builder";
import { InventoryEntryRef } from "./entry";

/**
 * Spine curation domain (Feature 11, #91) — the gateway's first `Mutation` fields:
 * `seedCapabilityModel` / `refineCapability` / `acceptCapability`, the contract the Refine
 * UI (#92) drives. Each resolver delegates to the injected `CapabilityRefinement` service
 * (UI-D3 — no store reach-through) and threads `ctx.context`, so every write is audited
 * with the caller's identity in the graph event log. Results are `InventoryEntry` — the
 * same projection the read path serves, so the UI can update from the mutation payload.
 */

builder.mutationType({
  description:
    "Spine curation (Feature 11, ADR-0010): seed a starter capability model, refine it, accept proposals.",
});

const RefineCapabilityActionRef = builder.enumType("RefineCapabilityAction", {
  values: ["RENAME", "ADD", "REMOVE", "REPARENT", "RELEVEL"] as const,
  description: "The refine-mode edits (feature doc §5): every edit is versioned + evidenced.",
});

const RefineCapabilityInputRef = builder.inputType("RefineCapabilityInput", {
  fields: (t) => ({
    action: t.field({ type: RefineCapabilityActionRef, required: true }),
    id: t.id({ description: "The spine node being refined (every action except ADD)." }),
    name: t.string({ description: "RENAME: the new name. ADD: the new node's name." }),
    parent: t.string({ description: "REPARENT/ADD: the parent spine node (id or name)." }),
    level: t.int({ description: "RELEVEL/ADD: the curated level (1–3, ADR-0010)." }),
    description: t.string({ description: "ADD: an optional one-line description." }),
  }),
});

const SeedCapabilityModelResultRef = builder
  .objectRef<SeedCapabilityModelResult>("SeedCapabilityModelResult")
  .implement({
    description:
      "The additive-merge outcome of a seed run: what arrived (seeded, awaiting acceptance) and how many proposals the spine already had.",
    fields: (t) => ({
      created: t.field({ type: [InventoryEntryRef], resolve: (r) => r.created }),
      skipped: t.exposeInt("skipped"),
    }),
  });

builder.mutationFields((t) => ({
  seedCapabilityModel: t.field({
    type: SeedCapabilityModelResultRef,
    description:
      "LLM-seed a starter capability model (L1 domains → L2 capabilities → L3 functions) as an additive merge: present nodes (name + parent match) are skipped, user edits are never touched.",
    args: { prompt: t.arg.string({ required: true }) },
    resolve: (_root, args, ctx) => ctx.refinement.seedModel(args.prompt, ctx.context),
  }),
  refineCapability: t.field({
    type: InventoryEntryRef,
    description:
      "Refine the spine — rename / add / remove / re-parent / re-level — as a versioned, evidenced change. Both the level-aware picker and drag-and-drop drive REPARENT.",
    args: { input: t.arg({ type: RefineCapabilityInputRef, required: true }) },
    resolve: (_root, args, ctx) =>
      ctx.refinement.refine(
        {
          action: args.input.action,
          id: args.input.id == null ? null : String(args.input.id),
          name: args.input.name,
          parent: args.input.parent,
          level: args.input.level,
          description: args.input.description,
        },
        ctx.context,
      ),
  }),
  acceptCapability: t.field({
    type: InventoryEntryRef,
    description:
      "Accept a seeded proposal: flips the separate `accepted` flag (+ timestamp). Provenance stays `seeded` forever; no cascade to children.",
    args: { id: t.arg.id({ required: true }) },
    resolve: (_root, args, ctx) => ctx.refinement.accept(String(args.id), ctx.context),
  }),
}));
