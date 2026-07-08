import { GraphQLError } from "graphql";
import type { GraphPort, Trigger } from "@dkm/knowledge-graph";
import type { QueryContext } from "@dkm/query";
import type { Evidence, InventoryEntry } from "@dkm/schema";
import type { CapabilitySeeder } from "./seeder";

/**
 * The **spine write side** (Feature 11, #91) — the gateway's first mutations, behind the
 * same port-and-adapter staging as the read path: this service composes only the abstract
 * {@link GraphPort} (writes carry an `api` trigger, so the graph event log audits every
 * refinement) and the {@link CapabilitySeeder} port. Resolvers see the
 * {@link CapabilityRefinement} interface via the context; the concrete service is wired in
 * `seed.ts` alongside the rest of the backend.
 *
 * Locked semantics (design review 2026-07-08, feature doc §4/§5/§9):
 *  - **seed** — additive merge, never replace: a proposal whose name *and* parent already
 *    exist in the living spine is skipped; existing nodes (user edits, accepted nodes) are
 *    never touched; new arrivals are `provenance: seeded`, awaiting acceptance.
 *  - **refine** — rename/add/remove/re-parent/re-level, each a versioned (patch bump),
 *    evidenced (`user-refinement`), audited change. REMOVE is a soft retire (bi-temporal
 *    `validTo`), never a hard delete.
 *  - **accept** — flips the separate `accepted` flag (+ timestamp); `provenance` is never
 *    rewritten; no cascade (a parent's acceptance says nothing about its children).
 */

const REFERENCE_CAPABILITY = "ReferenceCapability";
const CAPABILITY_CLASSIFICATION = "CapabilityClassification";
/** The curated spine range (ADR-0010): 1 domain · 2 capability · 3 function. */
const MIN_LEVEL = 1;
const MAX_LEVEL = 3;
/** A seeded node is a proposal, not an evidenced assertion (same prior as the Python leg). */
const SEED_CONFIDENCE = 0.5;
const PROMPT_PROVENANCE_CAP = 120;

export type RefineCapabilityAction = "RENAME" | "ADD" | "REMOVE" | "REPARENT" | "RELEVEL";

export interface RefineCapabilityInput {
  action: RefineCapabilityAction;
  /** The node being refined (every action except ADD). */
  id?: string | null;
  /** RENAME: the new name. ADD: the new node's name. */
  name?: string | null;
  /** REPARENT: the new parent (id or name). ADD: the parent (required for level > 1). */
  parent?: string | null;
  /** RELEVEL: the new level. ADD: the new node's level. */
  level?: number | null;
  /** ADD only. */
  description?: string | null;
}

export interface SeedCapabilityModelResult {
  created: InventoryEntry[];
  skipped: number;
}

/** What resolvers may call — the interface `context.ts` exposes (no adapter reach-through). */
export interface CapabilityRefinement {
  seedModel(prompt: string, context: QueryContext): Promise<SeedCapabilityModelResult>;
  refine(input: RefineCapabilityInput, context: QueryContext): Promise<InventoryEntry>;
  accept(id: string, context: QueryContext): Promise<InventoryEntry>;
}

function slug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "node";
}

function norm(name: string): string {
  return name.trim().toLowerCase();
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function bumpPatch(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? `${match[1]}.${match[2]}.${Number(match[3]) + 1}` : "1.0.1";
}

export class CapabilityRefinementService implements CapabilityRefinement {
  constructor(
    private readonly graph: GraphPort,
    private readonly seeder: CapabilitySeeder,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async seedModel(prompt: string, context: QueryContext): Promise<SeedCapabilityModelResult> {
    const proposals = await this.seeder.seed(prompt);
    const spine = await this.livingSpine();
    const present = new Set(spine.map((node) => this.mergeKey(str(node.name) ?? "", str(node.parent))));

    const evidence = this.evidence("capability-seed", `prompt: ${prompt.slice(0, PROMPT_PROVENANCE_CAP)}`);
    const created: InventoryEntry[] = [];
    let skipped = 0;

    for (const proposal of proposals) {
      const name = proposal.name?.trim();
      if (!name || proposal.level < MIN_LEVEL || proposal.level > MAX_LEVEL) {
        skipped += 1;
        continue;
      }
      const key = this.mergeKey(name, proposal.parent);
      if (present.has(key)) {
        skipped += 1; // already in the spine (or proposed twice) — additive means additive
        continue;
      }
      present.add(key);

      const base = proposal.level === 1 ? `seed-${slug(name)}` : `seed-${slug(proposal.parent!)}-${slug(name)}`;
      const node: InventoryEntry = {
        id: await this.uniqueId(base),
        type: REFERENCE_CAPABILITY,
        version: "1.0.0",
        lifecycle_status: "active",
        validFrom: this.now(),
        validTo: null,
        evidencedBy: [evidence],
        confidence: SEED_CONFIDENCE,
        name,
        level: proposal.level,
        framework: "custom",
        provenance: "seeded",
        ...(proposal.parent ? { parent: proposal.parent } : {}),
        ...(proposal.description ? { description: proposal.description } : {}),
      };
      await this.write(node, context);
      created.push(node);
    }
    return { created, skipped };
  }

  async refine(input: RefineCapabilityInput, context: QueryContext): Promise<InventoryEntry> {
    switch (input.action) {
      case "RENAME": {
        const node = await this.requireRef(input.id);
        const name = str(input.name ?? undefined);
        if (!name) throw new GraphQLError("RENAME requires a non-empty name");
        const oldName = str(node.name);
        const renamed = await this.update(node, { name }, `rename to “${name}”`, context);
        // Both spine children (`parent`) and classified placements (`assignedParent`) reference
        // their parent by denormalised *name*, so the rename must be written through to both —
        // otherwise the projection silently promotes curated children to roots and drops placed
        // capabilities into `unclassified`. Each rewrite is its own versioned, audited change.
        if (oldName && norm(oldName) !== norm(name)) {
          const children = (await this.livingSpine()).filter(
            (child) => child.id !== node.id && norm(str(child.parent) ?? "") === norm(oldName),
          );
          for (const child of children) {
            await this.update(child, { parent: name }, `follow parent rename to “${name}”`, context);
          }
          const placements = (await this.graph.findByType(CAPABILITY_CLASSIFICATION)).filter(
            (cls) =>
              cls.lifecycle_status !== "retired" &&
              norm(str(cls.assignedParent) ?? "") === norm(oldName),
          );
          for (const placement of placements) {
            await this.update(
              placement,
              { assignedParent: name },
              `follow parent rename to “${name}”`,
              context,
            );
          }
        }
        return renamed;
      }
      case "REPARENT": {
        const node = await this.requireRef(input.id);
        const parent = await this.requireParent(input.parent, (num(node.level) ?? 1) - 1);
        return this.update(node, { parent: str(parent.name)! }, `re-parent under “${str(parent.name)}”`, context);
      }
      case "RELEVEL": {
        const node = await this.requireRef(input.id);
        const level = this.requireLevel(input.level);
        const changes: Partial<InventoryEntry> =
          level === 1 ? { level, parent: undefined } : { level };
        return this.update(node, changes, `re-level to ${level}`, context);
      }
      case "ADD": {
        const name = str(input.name ?? undefined);
        if (!name) throw new GraphQLError("ADD requires a non-empty name");
        const level = this.requireLevel(input.level);
        let parentName: string | undefined;
        if (level > 1) {
          parentName = str((await this.requireParent(input.parent, level - 1)).name);
        } else if (str(input.parent ?? undefined)) {
          throw new GraphQLError("An L1 domain has no parent");
        }
        const node: InventoryEntry = {
          id: await this.uniqueId(`ref-user-${slug(name)}`),
          type: REFERENCE_CAPABILITY,
          version: "1.0.0",
          lifecycle_status: "active",
          validFrom: this.now(),
          validTo: null,
          evidencedBy: [this.evidence("user-refinement", `add by ${context.userId}`)],
          confidence: 1,
          name,
          level,
          framework: "custom",
          provenance: "authored",
          ...(parentName ? { parent: parentName } : {}),
          ...(str(input.description ?? undefined) ? { description: input.description } : {}),
        };
        await this.write(node, context);
        return node;
      }
      case "REMOVE": {
        const node = await this.requireRef(input.id);
        const result = await this.graph.deleteNode(node.id); // soft retire (bi-temporal validTo)
        if (!result.success) throw new GraphQLError(result.error?.message ?? `Could not remove ${node.id}`);
        return (await this.graph.getNode(node.id)) ?? node;
      }
      default:
        throw new GraphQLError(`Unknown refine action: ${String(input.action)}`);
    }
  }

  async accept(id: string, context: QueryContext): Promise<InventoryEntry> {
    const node = await this.requireRef(id);
    // Acceptance is its own curation axis: provenance is never rewritten, children untouched.
    return this.update(node, { accepted: true, acceptedAt: this.now() }, "accept", context);
  }

  // ---- Internals -------------------------------------------------------------

  private trigger(context: QueryContext): Trigger {
    return { type: "api", identity: context.userId };
  }

  private evidence(source: string, location: string): Evidence {
    return { source, location, fetchedAt: this.now(), sourceAuthority: "operational" };
  }

  private mergeKey(name: string, parent: string | undefined | null): string {
    return `${norm(name)} ${parent ? norm(parent) : ""}`;
  }

  private async livingSpine(): Promise<InventoryEntry[]> {
    const all = await this.graph.findByType(REFERENCE_CAPABILITY);
    return all.filter((node) => node.lifecycle_status !== "retired");
  }

  private async requireRef(id: string | null | undefined): Promise<InventoryEntry> {
    const wanted = str(id ?? undefined);
    if (!wanted) throw new GraphQLError("This action requires the id of a spine node");
    const node = await this.graph.getNode(wanted);
    if (!node || node.lifecycle_status === "retired") {
      throw new GraphQLError(`No living inventory entry ${wanted}`);
    }
    if (node.type !== REFERENCE_CAPABILITY) {
      throw new GraphQLError(`${wanted} is a ${node.type}, not a ReferenceCapability`);
    }
    return node;
  }

  /** Resolve a parent by id or name among the living spine, at exactly the required level. */
  private async requireParent(idOrName: string | null | undefined, requiredLevel: number): Promise<InventoryEntry> {
    const wanted = str(idOrName ?? undefined);
    if (!wanted) throw new GraphQLError("This action requires a parent (id or name)");
    const spine = await this.livingSpine();
    const needle = norm(wanted);
    const parent = spine.find((node) => node.id.toLowerCase() === needle || norm(str(node.name) ?? "") === needle);
    if (!parent) throw new GraphQLError(`No spine node matches parent “${wanted}”`);
    if (num(parent.level) !== requiredLevel) {
      throw new GraphQLError(
        `“${str(parent.name) ?? parent.id}” is level ${String(num(parent.level))} — the parent must be exactly one level above (level ${requiredLevel})`,
      );
    }
    return parent;
  }

  private requireLevel(level: number | null | undefined): number {
    if (typeof level !== "number" || !Number.isInteger(level) || level < MIN_LEVEL || level > MAX_LEVEL) {
      throw new GraphQLError(`level must be an integer between ${MIN_LEVEL} and ${MAX_LEVEL} (ADR-0010)`);
    }
    return level;
  }

  /** Apply a refinement: patch-bump the version, stamp updatedAt, append user evidence. */
  private async update(
    node: InventoryEntry,
    changes: Partial<InventoryEntry>,
    action: string,
    context: QueryContext,
  ): Promise<InventoryEntry> {
    const updated: InventoryEntry = {
      ...node,
      ...changes,
      version: bumpPatch(node.version),
      updatedAt: this.now(),
      evidencedBy: [...node.evidencedBy, this.evidence("user-refinement", `${action} by ${context.userId}`)],
    };
    await this.write(updated, context);
    return updated;
  }

  private async write(node: InventoryEntry, context: QueryContext): Promise<void> {
    const result = await this.graph.upsertNode(node, { trigger: this.trigger(context) });
    if (!result.success) {
      throw new GraphQLError(result.error?.message ?? `Could not write ${node.id}`);
    }
  }

  private async uniqueId(base: string): Promise<string> {
    let candidate = base;
    let suffix = 2;
    while (await this.graph.nodeExists(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    return candidate;
  }
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
