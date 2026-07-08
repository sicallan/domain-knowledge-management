import type { BusinessArchitectureNode } from "./useBusinessArchitecture";

/**
 * The drag-and-drop re-parenting seam (Feature 11, #92 — spec §5, ADR-0011). dnd-kit owns the
 * gesture; these pure functions own the *rules*: drop-target validity is level-aware (a curated
 * tile may only land on a curated parent exactly one level above — the same rule the Move-to…
 * picker offers and the gateway enforces), and a valid drop resolves to the `{node, parent}`
 * pair the REPARENT mutation takes.
 */

/** Structural slice of dnd-kit's `Active`/`Over`: the tile each side of the gesture carries. */
export interface DragEntry {
  data: { current?: { node?: BusinessArchitectureNode } | undefined };
}

/** Level-aware drop validity: curated → curated, exactly one level up, never onto itself. */
export function canDropOn(
  dragged: BusinessArchitectureNode,
  target: BusinessArchitectureNode,
): boolean {
  return (
    dragged.origin === "reference" &&
    target.origin === "reference" &&
    dragged.id !== target.id &&
    target.level === dragged.level - 1
  );
}

/** Resolve a finished drag to the REPARENT pair, or `null` when the drop is not legal. */
export function dropToReparent(
  active: DragEntry,
  over: DragEntry | null,
): { node: BusinessArchitectureNode; parent: BusinessArchitectureNode } | null {
  const node = active.data.current?.node;
  const parent = over?.data.current?.node;
  if (!node || !parent || !canDropOn(node, parent)) return null;
  return { node, parent };
}
