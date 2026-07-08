import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import type { BusinessArchitectureNode } from "./useBusinessArchitecture";

export interface MoveToDialogProps {
  /** The node being re-parented; `null` keeps the dialog closed. */
  node: BusinessArchitectureNode | null;
  /** The legal parents — every curated node exactly one level above `node` (level-aware). */
  candidates: BusinessArchitectureNode[];
  onPick: (parent: BusinessArchitectureNode) => void;
  onClose: () => void;
}

/**
 * The "Move to…" parent picker (Feature 11, #92 — spec §5): the keyboard-accessible
 * re-parenting path. Searchable; offers only level-legal parents (the same rule the gateway
 * enforces); Enter in the search box picks the first match, so the whole flow is
 * type-and-confirm. Drag-and-drop drives the same REPARENT mutation — this is the accessible
 * twin, not a fallback.
 */
export function MoveToDialog({ node, candidates, onPick, onClose }: MoveToDialogProps) {
  const [query, setQuery] = useState("");

  const close = (next: boolean) => {
    if (next) return;
    setQuery("");
    onClose();
  };
  const pick = (parent: BusinessArchitectureNode) => {
    setQuery("");
    onPick(parent);
  };

  const filtered = candidates.filter((candidate) =>
    candidate.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <Dialog.Root open={node !== null} onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 w-96 max-w-full -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-background p-4 shadow-lg">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold">
              Move {node?.name} to…
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="rounded-md px-2 py-1 hover:bg-muted">
                ✕
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            Choose the new parent — only nodes one level above are legal targets.
          </Dialog.Description>

          <input
            autoFocus
            aria-label="Search parents"
            placeholder="Type to filter…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && filtered[0]) pick(filtered[0]);
            }}
            className="mt-3 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />

          {filtered.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">No matching parents.</p>
          ) : (
            <ul className="mt-3 flex max-h-64 flex-col gap-1 overflow-y-auto">
              {filtered.map((candidate) => (
                <li key={candidate.id}>
                  <button
                    type="button"
                    onClick={() => pick(candidate)}
                    className="w-full rounded-md border border-border px-2 py-1.5 text-left text-sm hover:bg-muted"
                  >
                    {candidate.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
