/**
 * The **capability seeder port** (Feature 11, #91) — prompt → flat starter-model proposals
 * the `seedCapabilityModel` mutation merges into the spine. The LLM lives behind this seam:
 * dev/test/MSW use the deterministic {@link FakeCapabilitySeeder} (CI needs no key — the
 * CLAUDE.md CI contract), mirroring the canned starter of the *real* LLM leg, the Python
 * `dkm_enrichment seed-capability-model` CLI (whose JSONL rides the existing loader).
 * Wiring a live seeder here is the usual tracked follow-up, behind this port (OCP).
 */

/** One proposed spine node: level 1 domain / 2 capability / 3 function (ADR-0010). */
export interface SeedProposal {
  name: string;
  level: number;
  /** The parent proposal/spine node's *name* (spine convention: denormalised name refs). */
  parent?: string;
  description?: string;
}

export interface CapabilitySeeder {
  seed(prompt: string): Promise<SeedProposal[]>;
}

/**
 * The deterministic starter model — the same shape (and content) as the Python generator's
 * `FAKE_STARTER_MODEL`, flattened: 3 domains → 6 capabilities → 8 functions.
 */
const FAKE_STARTER: readonly SeedProposal[] = [
  { name: "Investment Management", level: 1, description: "Constructing and managing portfolios." },
  { name: "Portfolio Management", level: 2, parent: "Investment Management", description: "Running portfolios against mandates." },
  { name: "Portfolio Construction", level: 3, parent: "Portfolio Management" },
  { name: "Rebalancing", level: 3, parent: "Portfolio Management" },
  { name: "Investment Research", level: 2, parent: "Investment Management" },
  { name: "Security Analysis", level: 3, parent: "Investment Research" },
  { name: "Client & Distribution", level: 1 },
  { name: "Client Reporting", level: 2, parent: "Client & Distribution" },
  { name: "Performance Reporting", level: 3, parent: "Client Reporting" },
  { name: "Risk & Compliance", level: 1 },
  { name: "Compliance Management", level: 2, parent: "Risk & Compliance" },
  { name: "Regulatory Monitoring", level: 3, parent: "Compliance Management" },
  { name: "Investment Risk Management", level: 2, parent: "Risk & Compliance" },
];

/** A no-network seeder returning the canned starter regardless of prompt. */
export class FakeCapabilitySeeder implements CapabilitySeeder {
  async seed(_prompt: string): Promise<SeedProposal[]> {
    return [...FAKE_STARTER];
  }
}
