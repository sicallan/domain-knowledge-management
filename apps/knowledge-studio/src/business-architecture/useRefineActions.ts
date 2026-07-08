import { useCallback } from "react";
import { useMutation } from "urql";
import { ACCEPT_CAPABILITY_MUTATION, REFINE_CAPABILITY_MUTATION } from "./mutations";
import type { BusinessArchitectureNode } from "./useBusinessArchitecture";

export interface RefineActionsState {
  /** Accept one proposal (no cascade — spec §5). */
  accept: (node: BusinessArchitectureNode) => void;
  /** Accept a worklist of proposals, one per-node mutation each (bulk = iterate, spec §5). */
  acceptAll: (nodes: BusinessArchitectureNode[]) => Promise<void>;
  /** Rename a spine node (the gateway writes the new name through to child refs). */
  rename: (node: BusinessArchitectureNode, name: string) => void;
  /** Add a hand-authored child one level beneath `parent`. */
  addChild: (parent: BusinessArchitectureNode, name: string) => void;
  /** Remove a spine node — a soft retire, never a hard delete. */
  remove: (node: BusinessArchitectureNode) => void;
  /** Re-parent a node (picker and drag-and-drop both land here — spec §5). */
  reparent: (node: BusinessArchitectureNode, parent: BusinessArchitectureNode) => void;
  /** True while any curation write is in flight. */
  accepting: boolean;
  /** The last curation failure, if any (the gateway raises real GraphQLErrors). */
  error: string | null;
}

interface RefineInput {
  input: {
    action: "RENAME" | "ADD" | "REMOVE" | "REPARENT" | "RELEVEL";
    id?: string;
    name?: string;
    parent?: string;
    level?: number;
  };
}

/**
 * The Refine-mode write side (Feature 11, #92): wraps the `acceptCapability` and
 * `refineCapability` mutations. Every payload is an `InventoryEntry`, which
 * `useBusinessArchitecture` lists in its `additionalTypenames` — so each edit refetches the
 * projection and the grid reflects the mutation it just fired, no manual cache surgery.
 */
export function useRefineActions(): RefineActionsState {
  const [acceptState, executeAccept] = useMutation<unknown, { id: string }>(
    ACCEPT_CAPABILITY_MUTATION,
  );
  const [refineState, executeRefine] = useMutation<unknown, RefineInput>(
    REFINE_CAPABILITY_MUTATION,
  );

  const accept = useCallback(
    (node: BusinessArchitectureNode) => {
      void executeAccept({ id: node.id });
    },
    [executeAccept],
  );

  const acceptAll = useCallback(
    async (nodes: BusinessArchitectureNode[]) => {
      for (const node of nodes) {
        await executeAccept({ id: node.id });
      }
    },
    [executeAccept],
  );

  const rename = useCallback(
    (node: BusinessArchitectureNode, name: string) => {
      void executeRefine({ input: { action: "RENAME", id: node.id, name } });
    },
    [executeRefine],
  );

  const addChild = useCallback(
    (parent: BusinessArchitectureNode, name: string) => {
      void executeRefine({
        input: { action: "ADD", name, parent: parent.id, level: parent.level + 1 },
      });
    },
    [executeRefine],
  );

  const remove = useCallback(
    (node: BusinessArchitectureNode) => {
      void executeRefine({ input: { action: "REMOVE", id: node.id } });
    },
    [executeRefine],
  );

  const reparent = useCallback(
    (node: BusinessArchitectureNode, parent: BusinessArchitectureNode) => {
      void executeRefine({ input: { action: "REPARENT", id: node.id, parent: parent.id } });
    },
    [executeRefine],
  );

  return {
    accept,
    acceptAll,
    rename,
    addChild,
    remove,
    reparent,
    accepting: acceptState.fetching || refineState.fetching,
    error: acceptState.error?.message ?? refineState.error?.message ?? null,
  };
}
