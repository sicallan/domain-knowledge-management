import { useEffect, useState } from "react";
import {
  BusinessArchitecture,
  type BusinessArchitectureMode,
} from "../business-architecture/BusinessArchitecture";
import { MoveToDialog } from "../business-architecture/MoveToDialog";
import { collectProposed, collectReferenceAtLevel } from "../business-architecture/proposals";
import { SeedModelDialog } from "../business-architecture/SeedModelDialog";
import type { BusinessArchitectureNode } from "../business-architecture/useBusinessArchitecture";
import { useBusinessArchitecture } from "../business-architecture/useBusinessArchitecture";
import { useRefineActions } from "../business-architecture/useRefineActions";
import { CapabilityMap } from "../capability-map/CapabilityMap";
import { useCapabilityMap } from "../capability-map/useCapabilityMap";

type Lens = "raw" | "ea";

/**
 * The Capability Map screen — two lenses on the ingested domain's capabilities, toggled in place
 * (Feature 08, #86 — ADR-0009):
 *
 * - **Raw hierarchy** — the extracted BusinessCapability tree as-is (`level` / `parentCapability`),
 *   a deterministic projection of structure already in the graph (ADR-0008). Faithful, but on a real
 *   corpus it is 200+ near-synonym roots with implementation detail promoted to the top.
 * - **Normalised EA model** — the same capabilities classified into a curated BIZBOK/APQC reference
 *   spine (domain → capability → function / activity), with implementation detail and generic
 *   mentions explicitly *rejected* rather than shown as top-level capabilities. New, evidenced,
 *   correctable judgment (the classification pass) projected as a tree.
 *
 * The before/after juxtaposition on identical data is the platform's value proposition made visible.
 * The heading is always present so the route resolves mid-load/-error; the body swaps per lens.
 */
export function CapabilityMapScreen() {
  const [lens, setLens] = useState<Lens>("raw");
  const [focus, setFocus] = useState<string>("");
  const raw = useCapabilityMap(focus || null);
  const ea = useBusinessArchitecture(lens !== "ea");
  const [options, setOptions] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (focus === "" && raw.view) {
      setOptions(raw.view.roots.map((root) => ({ id: root.id, name: root.name })));
    }
  }, [focus, raw.view]);

  return (
    <section aria-labelledby="capability-map-heading" className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-2">
        <h1 id="capability-map-heading" className="text-xl font-semibold">
          Capability Map
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          The business-function map of the ingested domain. Switch between the{" "}
          <strong>raw hierarchy</strong> (capabilities exactly as extracted) and the{" "}
          <strong>normalised EA model</strong> (those capabilities classified into a curated
          BIZBOK/APQC reference architecture). (For the DDD subdomain/context view, see the Domain
          Map; for the conceptual model, the Overview.)
        </p>
      </div>

      <fieldset className="flex w-fit items-center gap-4 text-sm">
        <legend className="sr-only">Lens</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="capability-lens"
            checked={lens === "raw"}
            onChange={() => setLens("raw")}
          />
          <span>Raw hierarchy</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="capability-lens"
            checked={lens === "ea"}
            onChange={() => setLens("ea")}
          />
          <span>Normalised EA model</span>
        </label>
      </fieldset>

      {lens === "raw" ? (
        <RawLens
          view={raw.view}
          loading={raw.loading}
          error={raw.error}
          empty={raw.empty}
          focus={focus}
          options={options}
          onFocus={setFocus}
        />
      ) : (
        <EaLens
          view={ea.view}
          loading={ea.loading}
          error={ea.error}
          empty={ea.empty}
          refresh={ea.refresh}
        />
      )}
    </section>
  );
}

interface RawLensProps {
  view: ReturnType<typeof useCapabilityMap>["view"];
  loading: boolean;
  error: string | null;
  empty: boolean;
  focus: string;
  options: { id: string; name: string }[];
  onFocus: (id: string) => void;
}

function RawLens({ view, loading, error, empty, focus, options, onFocus }: RawLensProps) {
  return (
    <>
      {options.length > 0 && (
        <label className="flex w-fit items-center gap-2 text-sm">
          <span>Focus function</span>
          <select
            className="rounded-md border border-border bg-background px-2 py-1"
            value={focus}
            onChange={(event) => onFocus(event.target.value)}
          >
            <option value="">All capabilities</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {loading && !view && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading the capability map…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Couldn&rsquo;t load the capability map: {error}
        </p>
      )}
      {empty && (
        <p className="text-sm text-muted-foreground">
          No capabilities extracted yet — run <code>dkm process</code> over your documents, then this
          map fills in.
        </p>
      )}
      {view && !empty && <CapabilityMap view={view} />}
    </>
  );
}

interface EaLensProps {
  view: ReturnType<typeof useBusinessArchitecture>["view"];
  loading: boolean;
  error: string | null;
  empty: boolean;
  refresh: () => void;
}

function EaLens({ view, loading, error, empty, refresh }: EaLensProps) {
  const [mode, setMode] = useState<BusinessArchitectureMode>("outline");
  const [seedOpen, setSeedOpen] = useState(false);
  const [refining, setRefining] = useState(false);
  const [moveTarget, setMoveTarget] = useState<BusinessArchitectureNode | null>(null);
  const refineActions = useRefineActions();
  const proposals = view ? collectProposed(view.domains) : [];
  const moveCandidates =
    view && moveTarget ? collectReferenceAtLevel(view.domains, moveTarget.level - 1) : [];

  const seedButton = (
    <button
      type="button"
      onClick={() => setSeedOpen(true)}
      className="rounded-md border border-dashed border-border px-2 py-1 text-muted-foreground"
    >
      Seed a model…
    </button>
  );

  return (
    <>
      {view && !empty && (
        <div className="flex w-fit flex-wrap items-center gap-3 text-sm">
          <div role="group" aria-label="Diagram style" className="flex w-fit gap-1">
            {(
              [
                ["outline", "Outline"],
                ["block", "Block diagram"],
                ["grid", "Capability grid"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={`rounded-md border border-border px-2 py-1 ${
                  mode === value ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={refining}
            onClick={() => {
              // Refine edits live on the grid tiles, so entering Refine lands you there.
              if (!refining) setMode("grid");
              setRefining(!refining);
            }}
            className={`rounded-md border px-2 py-1 ${
              refining
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground"
            }`}
          >
            ✎ Refine
          </button>
          {refining && proposals.length > 0 && (
            <button
              type="button"
              disabled={refineActions.accepting}
              // The trailing refresh closes the bulk-mutation/invalidation race (see useBusinessArchitecture).
              onClick={() => void refineActions.acceptAll(proposals).then(refresh)}
              className="rounded-md border border-border px-2 py-1 text-muted-foreground disabled:opacity-50"
            >
              Accept all ({proposals.length})
            </button>
          )}
          {seedButton}
          {refineActions.error && (
            <p role="alert" className="text-sm text-destructive">
              Couldn&rsquo;t apply the refinement: {refineActions.error}
            </p>
          )}
        </div>
      )}

      {loading && !view && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading the business-architecture model…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Couldn&rsquo;t load the business-architecture model: {error}
        </p>
      )}
      {empty && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted-foreground">
            No capability model yet — seed a starter model from a business description, or run{" "}
            <code>dkm classify-architecture</code> to normalise extracted capabilities into a
            curated reference spine.
          </p>
          {seedButton}
        </div>
      )}
      {view && !empty && (
        <BusinessArchitecture
          view={view}
          mode={mode}
          refine={
            refining
              ? {
                  onAccept: refineActions.accept,
                  onRename: refineActions.rename,
                  onAddChild: refineActions.addChild,
                  onRemove: refineActions.remove,
                  onMove: setMoveTarget,
                  onReparent: refineActions.reparent,
                }
              : undefined
          }
        />
      )}

      <SeedModelDialog open={seedOpen} onOpenChange={setSeedOpen} />
      <MoveToDialog
        node={moveTarget}
        candidates={moveCandidates}
        onPick={(parent) => {
          if (moveTarget) refineActions.reparent(moveTarget, parent);
          setMoveTarget(null);
        }}
        onClose={() => setMoveTarget(null)}
      />
    </>
  );
}
