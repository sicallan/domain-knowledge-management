import type { CapabilityCounts } from "../capability-map/useCapabilityMap";
import { isProposed } from "./proposals";
import type { BusinessArchitectureNode } from "./useBusinessArchitecture";

/**
 * Colour-per-column palette (deep, AA-safe with white header text) assigned to L2 capabilities by
 * position — the poster idiom where each capability owns a colour its functions inherit. Cycles for
 * domains with more than ten capabilities.
 */
const COLUMN_HUES = [
  "#1e3a63", "#0f5f5c", "#2f6b3a", "#5b4488", "#5c5a1e",
  "#9a4d17", "#2b5391", "#285157", "#6d2b52", "#2e5d47",
] as const;

/** The L1 domain banner — a near-black slate that anchors the poster and sits above the hued columns. */
const DOMAIN_BANNER = "#141b2a";

/** 1 domain · 2 capability · 3 function · 4 activity — always conveyed in words, not colour alone. */
const LEVEL_LABELS: Record<number, string> = { 1: "domain", 2: "capability", 3: "function", 4: "activity" };
const levelLabel = (level: number): string => LEVEL_LABELS[level] ?? `level ${level}`;

const COUNT_LABELS: [keyof CapabilityCounts, string][] = [
  ["rules", "rule"],
  ["invariants", "invariant"],
  ["decisions", "decision"],
  ["concepts", "concept"],
  ["realisations", "realisation"],
];

/** ["4 rules", "2 decisions"] — the non-zero attached-evidence counts on a classified node. */
function countBadges(counts?: CapabilityCounts | null): string[] {
  if (!counts) return [];
  return COUNT_LABELS.filter(([key]) => counts[key] > 0).map(
    ([key, noun]) => `${counts[key]} ${noun}${counts[key] === 1 ? "" : "s"}`,
  );
}

/**
 * The Refine-mode affordances a tile offers (Feature 11, #92 — spec §5). Present only when the
 * grid is in Refine mode; the grid itself stays pure — every action is a callback the screen
 * wires to the gateway mutations.
 */
export interface RefineActions {
  onAccept: (node: BusinessArchitectureNode) => void;
}

/** The per-tile ✓ accept, offered on proposals only (accepting never cascades — spec §5). */
function AcceptButton({
  node,
  refine,
  strong,
}: {
  node: BusinessArchitectureNode;
  refine?: RefineActions;
  strong?: boolean;
}) {
  if (!refine || !isProposed(node)) return null;
  return (
    <button
      type="button"
      aria-label={`Accept ${node.name}`}
      title="Accept this proposal"
      onClick={() => refine.onAccept(node)}
      className={`w-fit rounded-md border px-1.5 text-xs font-semibold ${
        strong
          ? "border-white/70 text-white hover:bg-white/10"
          : "border-border text-muted-foreground hover:bg-muted"
      }`}
    >
      ✓ Accept
    </button>
  );
}

/**
 * Evidence already anchored beneath a proposal — the strong "accept me" cue (feature doc §4/§5).
 * Evidence means *classified* material: attached counts, a classified child, or — for an L3
 * function, where anything deeper is by construction a classified L4 activity (ADR-0010) — any
 * descendants at all. Curated/seeded children are proposals, not evidence.
 */
function isEvidenced(node: BusinessArchitectureNode): boolean {
  if (countBadges(node.counts).length > 0) return true;
  if (node.level >= 3 && node.descendantCount > 0) return true;
  return (node.children ?? []).some((child) => child.origin === "classified");
}

/**
 * The proposal marker: state in words, never colour/outline alone (a11y). A proposed node that has
 * already attracted anchored evidence reads as a strong accept cue.
 */
function ProposalBadge({ node, strong }: { node: BusinessArchitectureNode; strong?: boolean }) {
  if (!isProposed(node)) return null;
  const evidenced = isEvidenced(node);
  return (
    <span
      className={`w-fit rounded-full border border-dashed px-1.5 text-[0.6rem] font-medium ${
        strong ? "border-white/70 text-white/90" : "border-current text-amber-700 dark:text-amber-400"
      }`}
    >
      proposed{evidenced ? " · evidenced" : ""}
    </span>
  );
}

/** The dashed ring conveying "proposal" visually on a tile (paired with {@link ProposalBadge}). */
const PROPOSED_RING = { outline: "2px dashed currentColor", outlineOffset: "1px" } as const;

/** An L3 function as a tinted cell. Classified cells get a coloured left stripe + evidence/confidence. */
function FunctionCell({
  node,
  hue,
  refine,
}: {
  node: BusinessArchitectureNode;
  hue: string;
  refine?: RefineActions;
}) {
  const classified = node.origin === "classified";
  const badges = countBadges(node.counts);
  const confidence = typeof node.confidence === "number" ? `${Math.round(node.confidence * 100)}%` : null;
  return (
    <div
      className="flex flex-col gap-1 rounded-md border p-2 text-xs"
      style={{
        backgroundColor: `color-mix(in srgb, ${hue} 12%, hsl(var(--background)))`,
        borderColor: `color-mix(in srgb, ${hue} 30%, transparent)`,
        ...(classified ? { borderLeftWidth: "3px", borderLeftColor: hue } : {}),
        ...(isProposed(node) ? PROPOSED_RING : {}),
      }}
    >
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <span className="font-medium">{node.name}</span>
        <span className="text-[0.6rem] uppercase tracking-wide text-muted-foreground">
          {levelLabel(node.level)}
        </span>
      </div>
      <ProposalBadge node={node} />
      <AcceptButton node={node} refine={refine} />
      {badges.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {badges.map((badge) => (
            <span
              key={badge}
              className="rounded-full border border-border bg-background px-1.5 text-[0.6rem] text-muted-foreground"
            >
              {badge}
            </span>
          ))}
        </div>
      )}
      {confidence && (
        <span className="text-[0.6rem] font-medium text-muted-foreground">classified {confidence}</span>
      )}
      {node.descendantCount > 0 && (
        <span className="text-[0.6rem] text-muted-foreground">
          +{node.descendantCount} nested {node.descendantCount === 1 ? "activity" : "activities"}
        </span>
      )}
    </div>
  );
}

/** An L2 capability as a colour-headed column with its L3 functions stacked beneath. */
function CapabilityColumn({
  capability,
  hue,
  refine,
}: {
  capability: BusinessArchitectureNode;
  hue: string;
  refine?: RefineActions;
}) {
  const functions = capability.children ?? [];
  return (
    <div className="flex h-full flex-col gap-1.5">
      <div
        className="flex flex-col gap-0.5 rounded-md px-2.5 py-2 text-white"
        style={{ backgroundColor: hue, ...(isProposed(capability) ? PROPOSED_RING : {}) }}
      >
        <span className="text-sm font-semibold leading-tight">{capability.name}</span>
        <span className="text-[0.6rem] uppercase tracking-wide text-white/80">
          {levelLabel(capability.level)}
        </span>
        <ProposalBadge node={capability} strong />
        <AcceptButton node={capability} refine={refine} strong />
      </div>
      {functions.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {functions.map((fn) => (
            <li key={fn.id}>
              <FunctionCell node={fn} hue={hue} refine={refine} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[0.65rem] text-muted-foreground">No functions classified yet.</p>
      )}
    </div>
  );
}

/** One domain's poster: an L1 banner over a horizontally-scrolling row of capability columns. */
function PosterSection({
  domain,
  refine,
}: {
  domain: BusinessArchitectureNode;
  refine?: RefineActions;
}) {
  const columns = domain.children ?? [];
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex flex-wrap items-center gap-x-2 rounded-md px-4 py-3 text-white"
        style={{ backgroundColor: DOMAIN_BANNER, ...(isProposed(domain) ? PROPOSED_RING : {}) }}
      >
        <span className="font-semibold uppercase tracking-wide">{domain.name}</span>
        <span className="text-[0.65rem] uppercase tracking-wide text-white/70">
          {levelLabel(domain.level)}
        </span>
        <ProposalBadge node={domain} strong />
        <AcceptButton node={domain} refine={refine} strong />
      </div>
      {columns.length === 0 ? (
        <p className="text-sm text-muted-foreground">No capabilities beneath this domain yet.</p>
      ) : (
        <div className="overflow-x-auto pb-1">
          {/* flex-1 tiles columns evenly, but max-w keeps a lone capability a card, not a full-width band. */}
          <ul className="flex gap-2" style={{ minWidth: `${columns.length * 168}px` }}>
            {columns.map((cap, i) => (
              <li key={cap.id} className="min-w-[180px] max-w-[300px] flex-1">
                <CapabilityColumn
                  capability={cap}
                  hue={COLUMN_HUES[i % COLUMN_HUES.length] ?? COLUMN_HUES[0]}
                  refine={refine}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export interface CapabilityGridProps {
  domains: BusinessArchitectureNode[];
  /** Present in ✎ Refine mode only: lights up the per-tile curation affordances. */
  refine?: RefineActions;
}

/**
 * The **capability grid** — the business-capability-model poster idiom (an L1 domain banner, its L2
 * capabilities as colour-coded columns, L3 functions as tinted cells beneath each). Pure: renders
 * the {@link BusinessArchitectureView} domains it is given. Classified cells surface their
 * attached-evidence badges + classifier confidence and a coloured left stripe; deeper L4 activities
 * fold into a "+N" count so the poster stays three-level. Structure is an accessible nested list, so
 * the grid is screen-reader legible and level is always stated in words — not encoded in colour alone.
 */
export function CapabilityGrid({ domains, refine }: CapabilityGridProps) {
  return (
    <ul aria-label="Business-architecture capability grid" className="flex flex-col gap-6">
      {domains.map((domain) => (
        <li key={domain.id}>
          <PosterSection domain={domain} refine={refine} />
        </li>
      ))}
    </ul>
  );
}
