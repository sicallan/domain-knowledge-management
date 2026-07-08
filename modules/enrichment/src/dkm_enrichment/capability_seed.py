"""The capability seed generator (Feature 11, #91 — ADR-0010).

**Seed** is the first leg of seed → refine → anchor: ask the LLM (behind the
:class:`LLMGateway` port, so the ``FakeGateway`` exercises it in CI with no key) for a starter
capability model for a named business, and emit it as schema-valid ``ReferenceCapability``
JSONL — L1 domains → L2 capabilities → L3 functions — for the existing loader
(extract-once/load-many). Every node is a *proposal*, not truth: marked ``provenance: seeded``,
awaiting the user's ``accepted`` flag, and carrying the seed prompt as provenance.

Re-seeding is an **additive merge, never a replace** (design review 2026-07-08): a proposal
whose *name and parent* already exist in the spine is skipped; existing nodes (user edits,
accepted nodes) are never touched — the generator only ever emits new nodes. Ids are
deterministic (``seed-<domain>[-<capability>[-<function>]]`` slugs) so a re-run upserts rather
than duplicates.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Any

from dkm_enrichment.gateway.base import LLMGateway
from dkm_enrichment.models import JsonlEntry, LLMOptions, SourceProvenance
from dkm_enrichment.seed_schemas import build_seed_result_schema

REFERENCE_CAPABILITY_TYPE = "ReferenceCapability"
_ENTRY_VERSION = "1.0.0"
# A seed is a proposal, not an evidenced assertion — same neutral prior as classification.
_SEED_CONFIDENCE = 0.5
_PROMPT_PROVENANCE_CAP = 120


def _now_iso() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def _slug(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "node"


def _norm(name: str) -> str:
    return name.strip().lower()


# A small, deterministic starter model for ``--fake`` runs (CI / QUICKSTART plumbing): enough
# three-tier structure to exercise the grid and the loader, with no claim to completeness.
FAKE_STARTER_MODEL: dict[str, Any] = {
    "domains": [
        {
            "name": "Investment Management",
            "description": "Constructing and managing portfolios.",
            "capabilities": [
                {
                    "name": "Portfolio Management",
                    "description": "Running portfolios against mandates.",
                    "functions": [
                        {"name": "Portfolio Construction"},
                        {"name": "Rebalancing"},
                    ],
                },
                {
                    "name": "Investment Research",
                    "functions": [{"name": "Security Analysis"}],
                },
            ],
        },
        {
            "name": "Client & Distribution",
            "capabilities": [
                {
                    "name": "Client Reporting",
                    "functions": [{"name": "Performance Reporting"}],
                },
            ],
        },
        {
            "name": "Risk & Compliance",
            "capabilities": [
                {
                    "name": "Compliance Management",
                    "functions": [{"name": "Regulatory Monitoring"}],
                },
                {"name": "Investment Risk Management"},
            ],
        },
    ]
}


def fake_seed_router(_prompt: str, _schema: dict[str, Any], _options: LLMOptions) -> dict[str, Any]:
    """A :class:`~dkm_enrichment.gateway.fake.FakeGateway` router returning the canned starter."""

    return FAKE_STARTER_MODEL


def build_seed_prompt(business_description: str) -> str:
    """Ask the model for a curated three-tier starter capability model (target, not evidence)."""

    return (
        "You are a business architect (BIZBOK / APQC) drafting a reference capability model — "
        "the curated *target* view of what a business of this kind should do, not evidence of "
        "any specific organisation.\n\n"
        f"The business: {business_description}\n\n"
        "Produce a three-tier model:\n"
        "- Level 1: the enterprise domains (the 8–12 major areas of the business).\n"
        "- Level 2: the business capabilities within each domain.\n"
        "- Level 3: the business functions carried out within each capability.\n\n"
        "Use concise, industry-standard business-architecture names (no vendor or product "
        "names), and give each node a one-line description. Be comprehensive across the whole "
        "business — include supporting domains (risk, compliance, technology, corporate "
        "services), not just the front office."
    )


def _seed_entry(
    name: str,
    level: int,
    parent: str | None,
    description: str | None,
    entry_id: str,
    prompt_location: str,
    now: str,
) -> JsonlEntry:
    evidence = {
        "source": "capability-seed",
        "location": prompt_location,
        "fetchedAt": now,
        "sourceAuthority": "operational",
    }
    # The full loader-shaped payload (pipeline convention) so the canonical schema gate is real.
    data: dict[str, Any] = {
        "id": entry_id,
        "type": REFERENCE_CAPABILITY_TYPE,
        "version": _ENTRY_VERSION,
        "lifecycle_status": "active",
        "evidencedBy": [evidence],
        "validFrom": now,
        "name": name,
        "level": level,
        "framework": "custom",
        "provenance": "seeded",
    }
    if parent is not None:
        data["parent"] = parent
    if description:
        data["description"] = description
    return JsonlEntry(
        id=entry_id,
        type=REFERENCE_CAPABILITY_TYPE,
        version=_ENTRY_VERSION,
        source=SourceProvenance(
            file="capability-seed",
            location=prompt_location,
            fetchedAt=now,
            sourceAuthority="operational",
        ),
        confidence=_SEED_CONFIDENCE,
        extractedAt=now,
        data=data,
    )


def _existing_keys(existing: list[JsonlEntry] | None) -> set[tuple[str, str]]:
    """The ``(name, parent)`` identity of every node already in the spine."""

    keys: set[tuple[str, str]] = set()
    for entry in existing or []:
        name = entry.data.get("name")
        if not isinstance(name, str) or not name.strip():
            continue
        parent = entry.data.get("parent")
        parent_key = _norm(parent) if isinstance(parent, str) else ""
        keys.add((_norm(name), parent_key))
    return keys


def _name_of(record: Any) -> str | None:
    if not isinstance(record, dict):
        return None
    name = record.get("name")
    return name if isinstance(name, str) and name.strip() else None


def _description_of(record: dict[str, Any]) -> str | None:
    description = record.get("description")
    return description if isinstance(description, str) and description.strip() else None


def _children_of(record: dict[str, Any], key: str) -> list[Any]:
    children = record.get(key)
    return children if isinstance(children, list) else []


async def seed_capability_model(
    gateway: LLMGateway,
    business_description: str,
    *,
    options: LLMOptions | None = None,
    existing: list[JsonlEntry] | None = None,
    now: str | None = None,
) -> list[JsonlEntry]:
    """Seed a starter spine — one seeded ``ReferenceCapability`` per genuinely new node.

    Nodes the model returns without a usable ``name`` are skipped with their subtree (their
    children would have no parent to reference). Nodes already present in ``existing`` (name and
    parent both match, case-insensitively) are skipped — the additive-merge rule — but their
    *new* children are still emitted, parented by name onto the existing node.
    """

    timestamp = now or _now_iso()
    prompt_location = f"prompt: {business_description[:_PROMPT_PROVENANCE_CAP]}"
    response = await gateway.extract_structured(
        build_seed_prompt(business_description), build_seed_result_schema(), options
    )

    present = _existing_keys(existing)
    outputs: list[JsonlEntry] = []

    def emit(record: dict[str, Any], level: int, parent: str | None, id_prefix: str) -> str:
        name = _name_of(record)
        assert name is not None  # callers pre-check
        node_id = f"{id_prefix}-{_slug(name)}"
        key = (_norm(name), _norm(parent) if parent else "")
        if key not in present:
            present.add(key)  # also dedupes within one seed response
            outputs.append(
                _seed_entry(
                    name, level, parent, _description_of(record),
                    node_id, prompt_location, timestamp,
                )
            )
        return node_id

    domains = response.result.get("domains")
    for domain in domains if isinstance(domains, list) else []:
        if _name_of(domain) is None:
            continue
        domain_id = emit(domain, 1, None, "seed")
        for capability in _children_of(domain, "capabilities"):
            if _name_of(capability) is None:
                continue
            capability_id = emit(capability, 2, _name_of(domain), domain_id)
            for function in _children_of(capability, "functions"):
                if _name_of(function) is None:
                    continue
                emit(function, 3, _name_of(capability), capability_id)

    return outputs
