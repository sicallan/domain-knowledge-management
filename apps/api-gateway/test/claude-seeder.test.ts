import { describe, expect, it } from "vitest";
import { ClaudeCapabilitySeeder, resolveSeeder, type SeederClient } from "../src/claude-seeder";
import { FakeCapabilitySeeder } from "../src/seeder";

/**
 * The **live** capability seeder behind `seedCapabilityModel` (Feature 11, #92) — the TS twin
 * of the Python `dkm_enrichment` seed generator, behind the same `CapabilitySeeder` port. The
 * Claude client is injected (structural seam), so these tests run with no key and no network;
 * an env-gated live smoke follows the CLAUDE.md CI contract (auto-skips without
 * `ANTHROPIC_API_KEY`). Field-measured lesson from #91 baked in as behaviour: a reply truncated
 * at `max_tokens` must fail loudly, never parse as an empty model.
 */

type CreateParams = Parameters<SeederClient["messages"]["create"]>[0];

const NESTED_MODEL = {
  domains: [
    {
      name: "Investment Management",
      description: "Constructing and managing portfolios.",
      capabilities: [
        {
          name: "Portfolio Management",
          functions: [{ name: "Rebalancing" }, { name: "" }],
        },
        { name: "", functions: [{ name: "Orphaned Function" }] },
      ],
    },
    { name: "Corporate Services" },
  ],
};

function fakeClient(response: {
  stop_reason: string | null;
  content: { type: string; input?: unknown }[];
}): { client: SeederClient; calls: CreateParams[] } {
  const calls: CreateParams[] = [];
  return {
    calls,
    client: {
      messages: {
        create: (params: CreateParams) => {
          calls.push(params);
          return Promise.resolve(response);
        },
      },
    },
  };
}

describe("ClaudeCapabilitySeeder", () => {
  it("flattens the tool-use reply into levelled proposals, skipping nameless subtrees", async () => {
    const { client } = fakeClient({
      stop_reason: "tool_use",
      content: [{ type: "tool_use", input: NESTED_MODEL }],
    });
    const proposals = await new ClaudeCapabilitySeeder(client).seed("asset manager");

    expect(proposals).toEqual([
      {
        name: "Investment Management",
        level: 1,
        description: "Constructing and managing portfolios.",
      },
      { name: "Portfolio Management", level: 2, parent: "Investment Management" },
      { name: "Rebalancing", level: 3, parent: "Portfolio Management" },
      // The nameless capability and its subtree are skipped (children would have no parent);
      // the nameless function is skipped alone.
      { name: "Corporate Services", level: 1 },
    ]);
  });

  it("sends the business-architect prompt and forces the seed tool", async () => {
    const { client, calls } = fakeClient({
      stop_reason: "tool_use",
      content: [{ type: "tool_use", input: { domains: [] } }],
    });
    await new ClaudeCapabilitySeeder(client).seed("mid-size asset manager, incl. ESG");

    expect(calls).toHaveLength(1);
    const params = calls[0]!;
    expect(params.tool_choice).toEqual({ type: "tool", name: "propose_capability_model" });
    expect(params.tools?.[0]?.name).toBe("propose_capability_model");
    const text = JSON.stringify(params.messages);
    expect(text).toContain("mid-size asset manager, incl. ESG");
    expect(text).toMatch(/business architect/i);
  });

  it("fails loudly when the reply was truncated at max_tokens (the #91 field bug)", async () => {
    const { client } = fakeClient({ stop_reason: "max_tokens", content: [] });
    await expect(new ClaudeCapabilitySeeder(client).seed("bank")).rejects.toThrow(/max.?tokens/i);
  });

  it("fails loudly when no tool call came back", async () => {
    const { client } = fakeClient({
      stop_reason: "end_turn",
      content: [{ type: "text" }],
    });
    await expect(new ClaudeCapabilitySeeder(client).seed("bank")).rejects.toThrow(/tool/i);
  });
});

describe("resolveSeeder", () => {
  it("stays on the deterministic fake without a key (the CI contract)", () => {
    expect(resolveSeeder({})).toBeInstanceOf(FakeCapabilitySeeder);
  });

  it("goes live when ANTHROPIC_API_KEY is set", () => {
    expect(resolveSeeder({ ANTHROPIC_API_KEY: "sk-test" })).toBeInstanceOf(
      ClaudeCapabilitySeeder,
    );
  });
});

// Live smoke (auto-skips without a key — the CLAUDE.md CI contract). The Python leg carries
// the full golden eval; this only proves the TS wiring reaches Claude and yields a real model.
describe.skipIf(!process.env.ANTHROPIC_API_KEY)("ClaudeCapabilitySeeder (live)", () => {
  it("seeds a real starter model", { timeout: 240_000 }, async () => {
    const seeder = resolveSeeder(process.env) as ClaudeCapabilitySeeder;
    const proposals = await seeder.seed("small UK asset manager");
    expect(proposals.length).toBeGreaterThan(10);
    expect(proposals.every((p) => p.level >= 1 && p.level <= 3)).toBe(true);
    expect(proposals.some((p) => p.level === 3)).toBe(true);
  });
});
