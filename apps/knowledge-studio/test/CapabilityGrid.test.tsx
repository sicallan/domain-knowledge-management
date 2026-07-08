import { render, screen, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { describe, expect, it } from "vitest";
import { CapabilityGrid } from "../src/business-architecture/CapabilityGrid";
import type { BusinessArchitectureNode } from "../src/business-architecture/useBusinessArchitecture";
import { AXE_OPTIONS } from "./helpers";

/**
 * The CapabilityGrid — the poster idiom asset managers actually draw: an L1 domain banner, its L2
 * capabilities laid out as colour-coded columns, and the L3 functions stacked as tinted cells
 * beneath each column. Classified cells carry their attached-evidence badges + classifier
 * confidence; deeper L4 activities fold into a "+N" count rather than a fourth visual tier.
 * Exercised as a pure component over a small synthetic model.
 */
const domains: BusinessArchitectureNode[] = [
  {
    id: "d1",
    name: "Investment Management",
    level: 1,
    origin: "reference",
    framework: "BIZBOK",
    descendantCount: 4,
    children: [
      {
        id: "c1",
        name: "Trading & Execution",
        level: 2,
        origin: "reference",
        framework: "BIZBOK",
        descendantCount: 3,
        children: [
          {
            id: "f1",
            name: "Authorisation",
            level: 3,
            origin: "classified",
            confidence: 0.86,
            rationale: "An order/trade-execution function.",
            counts: { rules: 4, invariants: 0, decisions: 2, concepts: 0, realisations: 0 },
            descendantCount: 0,
          },
          {
            id: "f2",
            name: "Settlement",
            level: 3,
            origin: "classified",
            confidence: 0.88,
            counts: { rules: 0, invariants: 1, decisions: 0, concepts: 0, realisations: 0 },
            descendantCount: 1,
            children: [
              {
                id: "a1",
                name: "Refunds",
                level: 4,
                origin: "classified",
                confidence: 0.8,
                counts: null,
                descendantCount: 0,
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "d2",
    name: "Operations & Fund Administration",
    level: 1,
    origin: "reference",
    framework: "BIZBOK",
    descendantCount: 0,
    children: [],
  },
];

describe("CapabilityGrid", () => {
  const renderGrid = () => render(<CapabilityGrid domains={domains} />);
  const grid = () => screen.getByRole("list", { name: "Business-architecture capability grid" });

  it("renders each domain as an L1 banner, labelled in words", () => {
    renderGrid();
    const banner = within(grid()).getByText("Investment Management").closest("div");
    // Level is conveyed as text, not colour alone (a11y).
    expect(banner).toHaveTextContent(/domain/i);
  });

  it("lays out L2 capabilities as columns and L3 functions as cells", () => {
    renderGrid();
    const region = grid();
    const column = within(region).getByText("Trading & Execution").closest("div");
    expect(column).toHaveTextContent(/capability/i);
    const cell = within(region).getByText("Authorisation").closest("li");
    expect(cell).toHaveTextContent(/function/i);
  });

  it("shows a classified cell's evidence badges and confidence", () => {
    renderGrid();
    const cell = within(grid()).getByText("Authorisation").closest("li");
    expect(cell).toHaveTextContent("2 decisions");
    expect(cell).toHaveTextContent(/86%/);
  });

  it("folds a deeper L4 activity into a count rather than a fourth tier", () => {
    renderGrid();
    const region = grid();
    // The activity itself is not drawn as its own cell…
    expect(within(region).queryByText("Refunds")).not.toBeInTheDocument();
    // …its parent function instead notes the nested count.
    expect(within(region).getByText("Settlement").closest("li")).toHaveTextContent(/\+1/);
  });

  it("renders a domain with no capabilities without crashing", () => {
    renderGrid();
    expect(within(grid()).getByText("Operations & Fund Administration")).toBeInTheDocument();
  });

  it("passes an axe accessibility baseline", async () => {
    const { container } = renderGrid();
    expect(await axe(container, AXE_OPTIONS)).toHaveNoViolations();
  });
});

/**
 * Seeded-vs-accepted tile states (Feature 11, #92 — spec §5): a seeded-but-unaccepted node is a
 * *proposal* and must read visually distinct (dashed ring) **and in words** (a11y); acceptance
 * clears the flag; a seeded node that has already attracted anchored evidence is surfaced as a
 * strong accept cue.
 */
const seededDomains: BusinessArchitectureNode[] = [
  {
    id: "d1",
    name: "Client & Distribution",
    level: 1,
    origin: "reference",
    framework: "custom",
    provenance: "seeded",
    accepted: false,
    descendantCount: 3,
    children: [
      {
        id: "c1",
        name: "Client Reporting",
        level: 2,
        origin: "reference",
        framework: "custom",
        provenance: "seeded",
        accepted: false,
        descendantCount: 2,
        children: [
          {
            id: "f1",
            name: "Performance Reporting",
            level: 3,
            origin: "reference",
            framework: "custom",
            provenance: "seeded",
            accepted: false,
            descendantCount: 0,
          },
          {
            id: "f2",
            name: "Fee Billing",
            level: 3,
            origin: "reference",
            framework: "custom",
            provenance: "seeded",
            accepted: true,
            descendantCount: 0,
          },
        ],
      },
      {
        id: "c2",
        name: "Onboarding",
        level: 2,
        origin: "reference",
        framework: "custom",
        provenance: "seeded",
        accepted: false,
        descendantCount: 1,
        children: [
          {
            id: "f3",
            name: "KYC Checks",
            level: 3,
            origin: "reference",
            framework: "custom",
            provenance: "seeded",
            accepted: false,
            descendantCount: 1,
            children: [
              {
                id: "a1",
                name: "Document Verification",
                level: 4,
                origin: "classified",
                confidence: 0.8,
                counts: null,
                descendantCount: 0,
              },
            ],
          },
        ],
      },
      {
        id: "c3",
        name: "Distribution Management",
        level: 2,
        origin: "reference",
        framework: "BIZBOK",
        descendantCount: 0,
        children: [],
      },
    ],
  },
];

describe("CapabilityGrid — seeded-vs-accepted states", () => {
  const renderGrid = () => render(<CapabilityGrid domains={seededDomains} />);
  const grid = () => screen.getByRole("list", { name: "Business-architecture capability grid" });

  it("marks a seeded-unaccepted function as a proposal, in words not colour alone", () => {
    renderGrid();
    const cell = within(grid()).getByText("Performance Reporting").closest("li");
    expect(cell).toHaveTextContent(/proposed/i);
  });

  it("marks seeded-unaccepted domains and capabilities too", () => {
    renderGrid();
    const banner = within(grid()).getByText("Client & Distribution").closest("div");
    expect(banner).toHaveTextContent(/proposed/i);
    const column = within(grid()).getByText("Client Reporting").closest("div");
    expect(column).toHaveTextContent(/proposed/i);
  });

  it("clears the proposal flag once a node is accepted", () => {
    renderGrid();
    const cell = within(grid()).getByText("Fee Billing").closest("li");
    expect(cell).not.toHaveTextContent(/proposed/i);
  });

  it("leaves hand-authored spine nodes unmarked", () => {
    renderGrid();
    const column = within(grid()).getByText("Distribution Management").closest("div");
    expect(column).not.toHaveTextContent(/proposed/i);
  });

  it("surfaces a seeded node that already attracted evidence as a strong accept cue", () => {
    renderGrid();
    // KYC Checks is seeded-unaccepted but has an anchored L4 activity beneath it.
    const cell = within(grid()).getByText("KYC Checks").closest("li");
    expect(cell).toHaveTextContent(/evidenced/i);
    // A merely-proposed sibling with no evidence carries no such cue.
    expect(within(grid()).getByText("Performance Reporting").closest("li")).not.toHaveTextContent(
      /evidenced/i,
    );
    // Seeded children are proposals, not evidence: a seeded L2 over seeded L3s is not "evidenced".
    expect(within(grid()).getByText("Client Reporting").closest("div")).not.toHaveTextContent(
      /evidenced/i,
    );
  });

  it("passes an axe accessibility baseline with seeded states", async () => {
    const { container } = renderGrid();
    expect(await axe(container, AXE_OPTIONS)).toHaveNoViolations();
  });
});
