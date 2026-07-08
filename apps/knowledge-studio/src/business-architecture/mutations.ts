import { gql } from "urql";

/**
 * The spine-curation mutations (Feature 11, #92) — the gateway contract #91 shipped:
 * `seedCapabilityModel` / `refineCapability` / `acceptCapability`. Every payload selects
 * `InventoryEntry` fields, and `useBusinessArchitecture` declares `InventoryEntry` in its
 * `additionalTypenames`, so any curation write invalidates the projection and the lens
 * refetches — the grid always reflects the mutation it just fired.
 */

export const SEED_CAPABILITY_MODEL_MUTATION = gql`
  mutation SeedCapabilityModel($prompt: String!) {
    seedCapabilityModel(prompt: $prompt) {
      created {
        id
      }
      skipped
    }
  }
`;

export const REFINE_CAPABILITY_MUTATION = gql`
  mutation RefineCapability($input: RefineCapabilityInput!) {
    refineCapability(input: $input) {
      id
      version
    }
  }
`;

export const ACCEPT_CAPABILITY_MUTATION = gql`
  mutation AcceptCapability($id: ID!) {
    acceptCapability(id: $id) {
      id
      version
    }
  }
`;
