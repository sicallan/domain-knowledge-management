import Anthropic from "@anthropic-ai/sdk";
import { FakeCapabilitySeeder } from "./seeder";
import type { CapabilitySeeder, SeedProposal } from "./seeder";

/**
 * The **live** capability seeder (Feature 11, #92) — Claude behind the {@link CapabilitySeeder}
 * port, so the `seedCapabilityModel` mutation reaches a real LLM when a key is present while
 * CI and MSW stay on the deterministic {@link FakeCapabilitySeeder} (the CLAUDE.md CI
 * contract). It mirrors the Python `dkm_enrichment` generator's contract: the same
 * business-architect prompt, the same three-tier tool schema, the same skip-nameless-subtree
 * flattening — and the same **fail-loudly-on-truncation** rule (#91's field bug: a reply cut
 * at `max_tokens` parsed as an empty model and "succeeded" with 0 nodes).
 */

/** Default model mirrors the Python leg's pin (spec 005 / D-P1.1). */
const DEFAULT_MODEL = "claude-sonnet-4-6";
/** Field-measured on #91: a real starter model runs past 8k output tokens. */
const DEFAULT_MAX_TOKENS = 20000;

const SEED_TOOL_NAME = "propose_capability_model";

/** The three-tier reply schema — the TS twin of `seed_schemas.build_seed_result_schema()`. */
function namedNode(description: string, extra: Record<string, unknown> = {}) {
  return {
    type: "object",
    required: ["name"],
    description,
    properties: {
      name: { type: "string", description: "A concise business-architecture name." },
      description: { type: "string", description: "One line on what this covers." },
      ...extra,
    },
  };
}

const SEED_TOOL = {
  name: SEED_TOOL_NAME,
  description: "Record the proposed three-tier reference capability model.",
  input_schema: {
    type: "object" as const,
    required: ["domains"],
    properties: {
      domains: {
        type: "array",
        description: "The L1 enterprise domains of the described business.",
        items: namedNode("An L1 enterprise domain.", {
          capabilities: {
            type: "array",
            description: "The L2 business capabilities within this domain.",
            items: namedNode("An L2 business capability.", {
              functions: {
                type: "array",
                description: "The L3 business functions carried out within this capability.",
                items: namedNode("An L3 business function."),
              },
            }),
          },
        }),
      },
    },
  },
};

/** The same curated-target framing the Python generator uses (`build_seed_prompt`). */
function buildSeedPrompt(businessDescription: string): string {
  return (
    "You are a business architect (BIZBOK / APQC) drafting a reference capability model — " +
    "the curated *target* view of what a business of this kind should do, not evidence of " +
    "any specific organisation.\n\n" +
    `The business: ${businessDescription}\n\n` +
    "Produce a three-tier model:\n" +
    "- Level 1: the enterprise domains (the 8–12 major areas of the business).\n" +
    "- Level 2: the business capabilities within each domain.\n" +
    "- Level 3: the business functions carried out within each capability.\n\n" +
    "Use concise, industry-standard business-architecture names (no vendor or product " +
    "names), and give each node a one-line description. Be comprehensive across the whole " +
    "business — include supporting domains (risk, compliance, technology, corporate " +
    "services), not just the front office."
  );
}

/**
 * The structural slice of the Anthropic client the seeder needs (injectable for tests):
 * SDK-typed params (so the real client assigns cleanly) with a loose reply shape (so a
 * test fake needs only `stop_reason` + minimal content blocks).
 */
export interface SeederClient {
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<{
      stop_reason: string | null;
      content: { type: string; input?: unknown }[];
    }>;
  };
}

interface NamedRecord {
  name?: unknown;
  description?: unknown;
  capabilities?: unknown;
  functions?: unknown;
}

function nameOf(record: unknown): string | undefined {
  const name = (record as NamedRecord | null)?.name;
  return typeof name === "string" && name.trim() ? name : undefined;
}

function descriptionOf(record: unknown): string | undefined {
  const description = (record as NamedRecord | null)?.description;
  return typeof description === "string" && description.trim() ? description : undefined;
}

function childrenOf(record: unknown, key: "capabilities" | "functions"): unknown[] {
  const children = (record as NamedRecord | null)?.[key];
  return Array.isArray(children) ? children : [];
}

/** Flatten the nested reply into {@link SeedProposal}s; a nameless node drops its subtree. */
function flattenModel(input: unknown): SeedProposal[] {
  const proposals: SeedProposal[] = [];
  const push = (record: unknown, level: number, parent?: string) => {
    const name = nameOf(record);
    if (!name) return;
    const description = descriptionOf(record);
    proposals.push({
      name,
      level,
      ...(parent ? { parent } : {}),
      ...(description ? { description } : {}),
    });
  };

  const domains = (input as { domains?: unknown } | null)?.domains;
  for (const domain of Array.isArray(domains) ? domains : []) {
    const domainName = nameOf(domain);
    if (!domainName) continue;
    push(domain, 1);
    for (const capability of childrenOf(domain, "capabilities")) {
      const capabilityName = nameOf(capability);
      if (!capabilityName) continue;
      push(capability, 2, domainName);
      for (const fn of childrenOf(capability, "functions")) {
        push(fn, 3, capabilityName);
      }
    }
  }
  return proposals;
}

export class ClaudeCapabilitySeeder implements CapabilitySeeder {
  constructor(
    private readonly client: SeederClient,
    private readonly model: string = DEFAULT_MODEL,
    private readonly maxTokens: number = DEFAULT_MAX_TOKENS,
  ) {}

  async seed(prompt: string): Promise<SeedProposal[]> {
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: this.maxTokens,
      tools: [SEED_TOOL],
      tool_choice: { type: "tool" as const, name: SEED_TOOL_NAME },
      messages: [{ role: "user", content: buildSeedPrompt(prompt) }],
    });

    // The #91 field bug, kept out for good: a truncated reply must never parse as "no model".
    if (response.stop_reason === "max_tokens") {
      throw new Error(
        `Capability seed reply was truncated at max_tokens (${this.maxTokens}) — ` +
          "raise the limit rather than accepting a partial model.",
      );
    }
    const toolUse = response.content.find((block) => block.type === "tool_use");
    if (!toolUse) {
      throw new Error("Capability seed reply carried no tool call — nothing to parse.");
    }
    return flattenModel(toolUse.input);
  }
}

/**
 * Pick the seeder for this process: live Claude when `ANTHROPIC_API_KEY` is present,
 * otherwise the deterministic fake — CI and standalone dev never need a key or network.
 */
export function resolveSeeder(env: Record<string, string | undefined> = process.env): CapabilitySeeder {
  if (env.ANTHROPIC_API_KEY) {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    return new ClaudeCapabilitySeeder(client, env.DKM_SEED_MODEL ?? DEFAULT_MODEL);
  }
  return new FakeCapabilitySeeder();
}
