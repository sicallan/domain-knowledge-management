import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useState } from "react";
import type { CapabilityCounts } from "../capability-map/useCapabilityMap";
import { canDropOn, dropToReparent } from "./dnd";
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
  onRename: (node: BusinessArchitectureNode, name: string) => void;
  onAddChild: (parent: BusinessArchitectureNode, name: string) => void;
  onRemove: (node: BusinessArchitectureNode) => void;
  /** Open the level-aware "Move to…" parent picker for this node (screen-hosted dialog). */
  onMove: (node: BusinessArchitectureNode) => void;
  /** Re-parent directly — a finished drag lands here (same mutation as the picker, spec §5). */
  onReparent: (node: BusinessArchitectureNode, parent: BusinessArchitectureNode) => void;
}

/**
 * The dnd-kit drag handle (⠿) a movable curated tile offers in Refine mode (ADR-0011).
 * dnd-kit's listeners/attributes make it keyboard-liftable (Space/Enter, arrows, drop).
 */
type DraggableHook = ReturnType<typeof useDraggable>;

function DragHandle({
  node,
  listeners,
  attributes,
  strong,
}: {
  node: BusinessArchitectureNode;
  listeners: DraggableHook["listeners"];
  attributes: DraggableHook["attributes"];
  strong?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={`Drag ${node.name}`}
      title={`Drag ${node.name}`}
      {...listeners}
      {...attributes}
      className={`w-fit cursor-grab rounded-md border px-1.5 text-xs font-semibold ${
        strong
          ? "border-white/70 text-white hover:bg-white/10"
          : "border-border text-muted-foreground hover:bg-muted"
      }`}
    >
      ⠿
    </button>
  );
}

/** Highlight a droppable tile while a level-legal drag hovers over it. */
const DROP_TARGET_RING = { outline: "3px solid currentColor", outlineOffset: "2px" } as const;

/** A small labelled tile action; `strong` restyles it for the coloured banner/header tiles. */
function TileButton({
  label,
  onClick,
  strong,
  children,
}: {
  label: string;
  onClick: () => void;
  strong?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`w-fit rounded-md border px-1.5 text-xs font-semibold ${
        strong
          ? "border-white/70 text-white hover:bg-white/10"
          : "border-border text-muted-foreground hover:bg-muted"
      }`}
    >
      {children}
    </button>
  );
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
    <TileButton label={`Accept ${node.name}`} strong={strong} onClick={() => refine.onAccept(node)}>
      ✓ Accept
    </TileButton>
  );
}

/** Rename ✎ + remove ✕, the edit affordances every tile offers in Refine mode (spec §5). */
function EditButtons({
  node,
  refine,
  strong,
  onRename,
}: {
  node: BusinessArchitectureNode;
  refine: RefineActions;
  strong?: boolean;
  onRename: () => void;
}) {
  return (
    <>
      <AcceptButton node={node} refine={refine} strong={strong} />
      <TileButton label={`Rename ${node.name}`} strong={strong} onClick={onRename}>
        ✎
      </TileButton>
      {node.level > 1 && (
        <TileButton label={`Move ${node.name}`} strong={strong} onClick={() => refine.onMove(node)}>
          Move…
        </TileButton>
      )}
      <TileButton label={`Remove ${node.name}`} strong={strong} onClick={() => refine.onRemove(node)}>
        ✕
      </TileButton>
    </>
  );
}

/** A one-shot name input: Enter commits (trimmed, non-empty), Escape or leaving cancels. */
function NameInput({
  label,
  defaultValue = "",
  onCommit,
  onCancel,
}: {
  label: string;
  defaultValue?: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  return (
    <input
      autoFocus
      aria-label={label}
      defaultValue={defaultValue}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          const value = event.currentTarget.value.trim();
          if (value) onCommit(value);
        } else if (event.key === "Escape") {
          onCancel();
        }
      }}
      onBlur={onCancel}
      className="rounded-md border border-border bg-background px-1.5 py-0.5 text-xs text-foreground"
    />
  );
}

/** The "+ add child" affordance: a dashed button that swaps to a {@link NameInput} when armed. */
function AddChildControl({
  parent,
  refine,
  adding,
  setAdding,
}: {
  parent: BusinessArchitectureNode;
  refine: RefineActions;
  adding: boolean;
  setAdding: (adding: boolean) => void;
}) {
  const childLabel = levelLabel(parent.level + 1);
  if (adding) {
    return (
      <NameInput
        label={`New ${childLabel} under ${parent.name}`}
        onCommit={(value) => {
          refine.onAddChild(parent, value);
          setAdding(false);
        }}
        onCancel={() => setAdding(false)}
      />
    );
  }
  return (
    <button
      type="button"
      aria-label={`Add ${childLabel} to ${parent.name}`}
      onClick={() => setAdding(true)}
      className="w-fit rounded-md border border-dashed border-border px-1.5 text-xs text-muted-foreground hover:bg-muted"
    >
      + {childLabel}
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
  const [renaming, setRenaming] = useState(false);
  // Curation applies to the spine only — classified cells are evidence, not editable nodes.
  const editable = refine && node.origin === "reference" ? refine : undefined;
  const drag = useDraggable({ id: node.id, data: { node }, disabled: !editable || node.level <= 1 });
  return (
    <div
      ref={drag.setNodeRef}
      className="flex flex-col gap-1 rounded-md border p-2 text-xs"
      style={{
        backgroundColor: `color-mix(in srgb, ${hue} 12%, hsl(var(--background)))`,
        borderColor: `color-mix(in srgb, ${hue} 30%, transparent)`,
        ...(classified ? { borderLeftWidth: "3px", borderLeftColor: hue } : {}),
        ...(isProposed(node) ? PROPOSED_RING : {}),
        ...(drag.isDragging ? { opacity: 0.5 } : {}),
      }}
    >
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        {editable && renaming ? (
          <NameInput
            label={`New name for ${node.name}`}
            defaultValue={node.name}
            onCommit={(value) => {
              editable.onRename(node, value);
              setRenaming(false);
            }}
            onCancel={() => setRenaming(false)}
          />
        ) : (
          <span className="font-medium">{node.name}</span>
        )}
        <span className="text-[0.6rem] uppercase tracking-wide text-muted-foreground">
          {levelLabel(node.level)}
        </span>
      </div>
      <ProposalBadge node={node} />
      {editable && (
        <div className="flex flex-wrap gap-1">
          <EditButtons node={node} refine={editable} onRename={() => setRenaming(true)} />
          {node.level > 1 && (
            <DragHandle node={node} listeners={drag.listeners} attributes={drag.attributes} />
          )}
        </div>
      )}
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
  const [editing, setEditing] = useState<"idle" | "rename" | "add">("idle");
  const editable = refine && capability.origin === "reference" ? refine : undefined;
  const drag = useDraggable({
    id: capability.id,
    data: { node: capability },
    disabled: !editable,
  });
  // The column header doubles as the drop target for L3 function cells.
  const drop = useDroppable({
    id: `drop-${capability.id}`,
    data: { node: capability },
    disabled: !editable,
  });
  const dragged = drop.active?.data.current?.node as BusinessArchitectureNode | undefined;
  const dropReady = drop.isOver && dragged && canDropOn(dragged, capability);
  return (
    <div className="flex h-full flex-col gap-1.5">
      <div
        ref={(element) => {
          drag.setNodeRef(element);
          drop.setNodeRef(element);
        }}
        className="flex flex-col gap-0.5 rounded-md px-2.5 py-2 text-white"
        style={{
          backgroundColor: hue,
          ...(isProposed(capability) ? PROPOSED_RING : {}),
          ...(drag.isDragging ? { opacity: 0.5 } : {}),
          ...(dropReady ? DROP_TARGET_RING : {}),
        }}
      >
        {editable && editing === "rename" ? (
          <NameInput
            label={`New name for ${capability.name}`}
            defaultValue={capability.name}
            onCommit={(value) => {
              editable.onRename(capability, value);
              setEditing("idle");
            }}
            onCancel={() => setEditing("idle")}
          />
        ) : (
          <span className="text-sm font-semibold leading-tight">{capability.name}</span>
        )}
        <span className="text-[0.6rem] uppercase tracking-wide text-white/80">
          {levelLabel(capability.level)}
        </span>
        <ProposalBadge node={capability} strong />
        {editable && (
          <div className="flex flex-wrap gap-1">
            <EditButtons
              node={capability}
              refine={editable}
              strong
              onRename={() => setEditing("rename")}
            />
            <DragHandle
              node={capability}
              listeners={drag.listeners}
              attributes={drag.attributes}
              strong
            />
          </div>
        )}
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
      {editable && (
        <AddChildControl
          parent={capability}
          refine={editable}
          adding={editing === "add"}
          setAdding={(adding) => setEditing(adding ? "add" : "idle")}
        />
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
  const [editing, setEditing] = useState<"idle" | "rename" | "add">("idle");
  const editable = refine && domain.origin === "reference" ? refine : undefined;
  // The domain banner is the drop target for L2 capability columns.
  const drop = useDroppable({ id: `drop-${domain.id}`, data: { node: domain }, disabled: !editable });
  const dragged = drop.active?.data.current?.node as BusinessArchitectureNode | undefined;
  const dropReady = drop.isOver && dragged && canDropOn(dragged, domain);
  return (
    <div className="flex flex-col gap-2">
      <div
        ref={drop.setNodeRef}
        className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-4 py-3 text-white"
        style={{
          backgroundColor: DOMAIN_BANNER,
          ...(isProposed(domain) ? PROPOSED_RING : {}),
          ...(dropReady ? DROP_TARGET_RING : {}),
        }}
      >
        {editable && editing === "rename" ? (
          <NameInput
            label={`New name for ${domain.name}`}
            defaultValue={domain.name}
            onCommit={(value) => {
              editable.onRename(domain, value);
              setEditing("idle");
            }}
            onCancel={() => setEditing("idle")}
          />
        ) : (
          <span className="font-semibold uppercase tracking-wide">{domain.name}</span>
        )}
        <span className="text-[0.65rem] uppercase tracking-wide text-white/70">
          {levelLabel(domain.level)}
        </span>
        <ProposalBadge node={domain} strong />
        {editable && (
          <div className="flex flex-wrap items-center gap-1">
            <EditButtons node={domain} refine={editable} strong onRename={() => setEditing("rename")} />
            <AddChildControl
              parent={domain}
              refine={editable}
              adding={editing === "add"}
              setAdding={(adding) => setEditing(adding ? "add" : "idle")}
            />
          </div>
        )}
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
  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor));
  return (
    // The DndContext always wraps the grid (tile hooks need it); dragging is only enabled on
    // curated tiles in Refine mode. A finished, level-legal drop fires the same REPARENT the
    // Move-to… picker does (spec §5); anything else is a no-op.
    <DndContext
      sensors={sensors}
      onDragEnd={(event) => {
        const pair = dropToReparent(event.active, event.over);
        if (pair && refine) refine.onReparent(pair.node, pair.parent);
      }}
    >
      <ul aria-label="Business-architecture capability grid" className="flex flex-col gap-6">
        {domains.map((domain) => (
          <li key={domain.id}>
            <PosterSection domain={domain} refine={refine} />
          </li>
        ))}
      </ul>
    </DndContext>
  );
}
