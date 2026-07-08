# ADR-0011 — Drag-and-drop library for spine re-parenting: dnd-kit

- **Status**: Accepted
- **Date**: 2026-07-08
- **Deciders**: Platform architecture (mini-ADR flagged in the Feature 11 design review)
- **Related**: [Feature 11 — Capability seed → refine → anchor](../features/phase-3-ui/11-capability-seed-refine-anchor.md)
  (§5 commits to drag-and-drop re-parenting *day one*, alongside the Move-to… picker),
  [ADR-0007](./0007-component-library.md) (shadcn/Radix/Tailwind foundation),
  [dnd.ts](../../apps/knowledge-studio/src/business-architecture/dnd.ts) (the pure drop-rule seam),
  issue [#92](https://github.com/sicallan/domain-knowledge-management/issues/92)

## Context

Feature 11's Refine mode re-parents spine nodes two ways, both driving the same
`refineCapability` REPARENT mutation: a searchable level-aware picker (the accessible,
trivially-testable path) and **drag-and-drop** of grid tiles onto level-legal parents (the
pointer path). The picker ships regardless; the DnD mechanics need a library choice. The studio
is React 18 + Vite on a shadcn/Radix/Tailwind foundation (ADR-0007); tests run in jsdom over MSW.

## Options

1. **Native HTML5 drag-and-drop.** No dependency, but the API fights React (global DOM events,
   `dataTransfer` string payloads), has no keyboard path at all, and behaves inconsistently
   across browsers/touch. The a11y cost alone disqualifies it — spec §5 treats the keyboard
   path as a first-class twin, not a fallback.
2. **react-dnd.** Mature, but architected around the HTML5 backend (same keyboard gap unless a
   separate backend is bolted on), heavier conceptually (monitors/collectors), and its
   maintenance cadence has slowed.
3. **@dnd-kit/core (chosen).** Headless (fits the Tailwind/Radix idiom — we own all rendering),
   small (~10 kB core, tree-shakeable, zero deps), and **keyboard-accessible by design**: the
   built-in `KeyboardSensor` lifts/moves/drops via Space/Enter + arrows, with ARIA live
   announcements. Hooks (`useDraggable`/`useDroppable`) carry typed per-node `data`, which lets
   the level-validity rule live in a pure, jsdom-testable module rather than in gesture code.

## Decision

**@dnd-kit/core** — the core package only; the sortable preset is not needed (re-parenting is a
containment move, not list reordering). The drop *rules* (level-aware validity, resolution to
the REPARENT pair) live in [dnd.ts](../../apps/knowledge-studio/src/business-architecture/dnd.ts)
as pure functions so tests never have to simulate pointer gestures; dnd-kit owns only the
gesture and the accessibility plumbing.

## Consequences

- The keyboard path exists twice over (picker + dnd-kit's KeyboardSensor) — spec §5's intent.
- jsdom tests assert handles/rules, not pointer physics; a real-browser smoke of the drag
  gesture rides the existing manual QA flow (dev servers + demo seed).
- If richer DnD arrives later (multi-select, sort within a column), `@dnd-kit/sortable` extends
  the same context rather than forcing a rewrite (OCP).
