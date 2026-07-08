import { useCallback } from "react";
import { useMutation } from "urql";
import { ACCEPT_CAPABILITY_MUTATION } from "./mutations";
import type { BusinessArchitectureNode } from "./useBusinessArchitecture";

export interface RefineActionsState {
  /** Accept one proposal (no cascade — spec §5). */
  accept: (node: BusinessArchitectureNode) => void;
  /** Accept a worklist of proposals, one per-node mutation each (bulk = iterate, spec §5). */
  acceptAll: (nodes: BusinessArchitectureNode[]) => Promise<void>;
  /** True while any accept is in flight. */
  accepting: boolean;
  /** The last accept failure, if any (the gateway raises real GraphQLErrors). */
  error: string | null;
}

/**
 * The Refine-mode write side (Feature 11, #92): wraps the `acceptCapability` mutation. Every
 * payload is an `InventoryEntry`, which `useBusinessArchitecture` lists in its
 * `additionalTypenames` — so each accept refetches the projection and the tiles' proposal
 * flags flip without any manual cache surgery.
 */
export function useRefineActions(): RefineActionsState {
  const [state, executeAccept] = useMutation<unknown, { id: string }>(ACCEPT_CAPABILITY_MUTATION);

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

  return {
    accept,
    acceptAll,
    accepting: state.fetching,
    error: state.error?.message ?? null,
  };
}
