import type { BusinessArchitectureNode } from "./useBusinessArchitecture";

/**
 * Proposal state helpers (Feature 11, #92). A **proposal** is a seeded-but-unaccepted spine
 * node: `provenance` stays `seeded` forever (the machine origin is never erased — §9), so the
 * *awaiting-review* state is the combination with the separate `accepted` flag.
 */

/** A seeded-but-unaccepted spine node — rendered flagged, offered for acceptance. */
export function isProposed(node: BusinessArchitectureNode): boolean {
  return node.provenance === "seeded" && !node.accepted;
}

/** Every proposal in the tree, depth-first — the "Accept all (N)" worklist. */
export function collectProposed(domains: BusinessArchitectureNode[]): BusinessArchitectureNode[] {
  const found: BusinessArchitectureNode[] = [];
  const walk = (node: BusinessArchitectureNode): void => {
    if (isProposed(node)) found.push(node);
    for (const child of node.children ?? []) walk(child);
  };
  for (const domain of domains) walk(domain);
  return found;
}
