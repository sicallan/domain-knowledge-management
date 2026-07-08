import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { useMutation } from "urql";
import { SEED_CAPABILITY_MODEL_MUTATION } from "./mutations";

interface SeedResult {
  seedCapabilityModel: { created: { id: string }[]; skipped: number };
}

export interface SeedModelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The "Seed a model…" prompt dialog (Feature 11, #92 — spec §5): describe the business, and the
 * gateway's `seedCapabilityModel` proposes a starter L1→L2→L3 capability spine. The locked
 * re-seed semantics (§9) are stated in the copy — an **additive merge**: nodes the spine already
 * has are skipped, and the user's edits and accepted nodes are never touched. The outcome
 * (created vs already-present counts) is reported before the dialog is dismissed; new arrivals
 * render in the grid flagged *proposed*, awaiting acceptance.
 */
export function SeedModelDialog({ open, onOpenChange }: SeedModelDialogProps) {
  const [prompt, setPrompt] = useState("");
  const [result, executeSeed] = useMutation<SeedResult>(SEED_CAPABILITY_MODEL_MUTATION);

  const outcome = result.data?.seedCapabilityModel;
  const seeding = result.fetching;

  const close = (next: boolean) => {
    if (next) return;
    onOpenChange(false);
    setPrompt("");
  };

  return (
    <Dialog.Root open={open} onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 w-[28rem] max-w-full -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-background p-4 shadow-lg">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold">Seed a model…</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="rounded-md px-2 py-1 hover:bg-muted">
                ✕
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            Describe the business, and the LLM proposes a starter capability model — domains,
            capabilities and functions — for you to refine and accept. Seeding is an{" "}
            <strong>additive merge</strong>: nodes already in the model are skipped, and your edits
            and accepted nodes are never touched.
          </Dialog.Description>

          {outcome ? (
            <div className="mt-4 flex flex-col gap-3">
              <p role="status" className="text-sm">
                <strong>{outcome.created.length}</strong> proposal
                {outcome.created.length === 1 ? "" : "s"} added ·{" "}
                <strong>{outcome.skipped}</strong> already present. New arrivals are flagged{" "}
                <em>proposed</em> until you accept them.
              </p>
              <button
                type="button"
                onClick={() => close(false)}
                className="w-fit rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground"
              >
                Done
              </button>
            </div>
          ) : (
            <form
              className="mt-4 flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (prompt.trim()) void executeSeed({ prompt: prompt.trim() });
              }}
            >
              <label className="flex flex-col gap-1 text-sm">
                <span>Describe the business to model</span>
                <textarea
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  rows={3}
                  placeholder="e.g. mid-to-large asset manager, incl. stewardship & ESG"
                  className="rounded-md border border-border bg-background px-2 py-1.5"
                />
              </label>
              {result.error && (
                <p role="alert" className="text-sm text-destructive">
                  Couldn&rsquo;t seed the model: {result.error.message}
                </p>
              )}
              <button
                type="submit"
                disabled={seeding || !prompt.trim()}
                className="w-fit rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50"
              >
                {seeding ? "Seeding…" : "Seed model"}
              </button>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
