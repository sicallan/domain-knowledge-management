"""The capability seed generator (Feature 11, #91 — ADR-0010).

Seed is a *proposal*, not truth: the generator asks the LLM (behind the gateway — the
:class:`FakeGateway` here, so CI needs no key) for a starter capability model for a named
business and emits it as schema-valid ``ReferenceCapability`` JSONL — L1 domains → L2
capabilities → L3 functions, every node ``provenance: seeded`` and awaiting acceptance,
carrying the seed prompt as provenance. Re-seeding is an **additive merge**: proposals already
present in the spine (name *and* parent match) are skipped, and existing nodes are never
touched — the generator only ever emits new nodes.
"""

from __future__ import annotations

from typing import Any

from dkm_enrichment.capability_seed import (
    REFERENCE_CAPABILITY_TYPE,
    build_seed_prompt,
    seed_capability_model,
)
from dkm_enrichment.gateway.fake import FakeGateway
from dkm_enrichment.models import JsonlEntry, LLMOptions, SourceProvenance
from dkm_enrichment.schema_validation import SchemaValidator

_NOW = "2026-07-08T00:00:00.000Z"
_DESCRIPTION = "mid-to-large asset manager, incl. stewardship & ESG"

_SRC = SourceProvenance(
    file="curated-spine.jsonl", location="§1", fetchedAt="2026-01-01T00:00:00.000Z",
    sourceAuthority="operational",
)

# A scripted "starter model": 2 domains → 3 capabilities → 4 functions.
_STARTER: dict[str, Any] = {
    "domains": [
        {
            "name": "Investment Management",
            "description": "Managing portfolios and executing investment decisions.",
            "capabilities": [
                {
                    "name": "Portfolio Management",
                    "functions": [
                        {"name": "Portfolio Construction"},
                        {"name": "Rebalancing", "description": "Periodic drift correction."},
                    ],
                },
                {"name": "Trading & Execution", "functions": [{"name": "Order Management"}]},
            ],
        },
        {
            "name": "Investment Stewardship",
            "capabilities": [
                {"name": "Stewardship", "functions": [{"name": "Proxy Voting"}]},
            ],
        },
    ]
}


def _starter_router(_prompt: str, _schema: dict[str, Any], _opts: LLMOptions) -> dict[str, Any]:
    return _STARTER


def _existing(eid: str, name: str, level: int, parent: str | None = None) -> JsonlEntry:
    data: dict[str, Any] = {"name": name, "level": level, "framework": "BIZBOK"}
    if parent is not None:
        data["parent"] = parent
    return JsonlEntry(
        id=eid, type=REFERENCE_CAPABILITY_TYPE, version="1.0.0", source=_SRC,
        confidence=1.0, extractedAt="2026-01-01T00:00:00.000Z", data=data,
    )


async def test_emits_the_seeded_l1_l2_l3_spine() -> None:
    result = await seed_capability_model(
        FakeGateway(router=_starter_router), _DESCRIPTION, now=_NOW
    )

    assert len(result) == 9  # 2 domains + 3 capabilities + 4 functions
    assert all(e.type == REFERENCE_CAPABILITY_TYPE for e in result)
    by_name = {e.data["name"]: e for e in result}

    # L1 domains are roots.
    assert by_name["Investment Management"].data["level"] == 1
    assert "parent" not in by_name["Investment Management"].data

    # L2 capabilities parent their domain; L3 functions parent their capability.
    assert by_name["Portfolio Management"].data["level"] == 2
    assert by_name["Portfolio Management"].data["parent"] == "Investment Management"
    assert by_name["Portfolio Construction"].data["level"] == 3
    assert by_name["Portfolio Construction"].data["parent"] == "Portfolio Management"
    assert by_name["Proxy Voting"].data["parent"] == "Stewardship"


async def test_every_node_is_seeded_awaiting_acceptance() -> None:
    result = await seed_capability_model(
        FakeGateway(router=_starter_router), _DESCRIPTION, now=_NOW
    )

    for entry in result:
        assert entry.data["provenance"] == "seeded"
        assert entry.data["framework"] == "custom"
        # Acceptance is the user's move (a later mutation) — never pre-set by the seed.
        assert "accepted" not in entry.data
        assert "acceptedAt" not in entry.data


async def test_emitted_entries_pass_the_canonical_schema_gate() -> None:
    result = await seed_capability_model(
        FakeGateway(router=_starter_router), _DESCRIPTION, now=_NOW
    )

    validator = SchemaValidator()
    for entry in result:
        outcome = validator.validate_entry(entry.type, entry.data)
        assert outcome.valid, f"{entry.id}: {outcome.error}"


async def test_ids_are_deterministic_so_a_rerun_is_idempotent() -> None:
    first = await seed_capability_model(
        FakeGateway(router=_starter_router), _DESCRIPTION, now=_NOW
    )
    second = await seed_capability_model(
        FakeGateway(router=_starter_router), _DESCRIPTION, now=_NOW
    )
    assert [e.id for e in first] == [e.id for e in second]
    # A stable id per node means a loader upsert overwrites rather than duplicates.
    assert len({e.id for e in first}) == len(first)


async def test_reseed_is_an_additive_merge_never_a_replace() -> None:
    # The domain and one capability already exist (e.g. accepted / hand-edited by the user).
    spine = [
        _existing("ref-investment-management", "Investment Management", 1),
        _existing("ref-portfolio-management", "Portfolio Management", 2, "Investment Management"),
    ]
    result = await seed_capability_model(
        FakeGateway(router=_starter_router), _DESCRIPTION, existing=spine, now=_NOW
    )

    names = {e.data["name"] for e in result}
    # Present nodes are skipped, untouched…
    assert "Investment Management" not in names
    assert "Portfolio Management" not in names
    # …but their genuinely new children still arrive, parented onto the existing nodes.
    assert "Portfolio Construction" in names
    assert "Trading & Execution" in names
    assert len(result) == 7  # 9 proposals minus the 2 already present


async def test_merge_identity_is_name_and_parent_not_name_alone() -> None:
    # "Stewardship" exists — but under a different parent, so the proposal is a new node.
    spine = [_existing("ref-other-stewardship", "Stewardship", 2, "Corporate Governance")]
    result = await seed_capability_model(
        FakeGateway(router=_starter_router), _DESCRIPTION, existing=spine, now=_NOW
    )

    stewardship = [e for e in result if e.data["name"] == "Stewardship"]
    assert len(stewardship) == 1
    assert stewardship[0].data["parent"] == "Investment Stewardship"


async def test_nameless_records_are_skipped_with_their_subtree() -> None:
    def sparse_router(_p: str, _s: dict[str, Any], _o: LLMOptions) -> dict[str, Any]:
        return {
            "domains": [
                # A nameless domain: its children would have no parent to reference.
                {"capabilities": [{"name": "Orphaned Capability"}]},
                {
                    "name": "Risk & Compliance",
                    "capabilities": [
                        {"name": "Compliance Management", "functions": [{"description": "x"}]},
                        "not-even-an-object",
                    ],
                },
            ]
        }

    result = await seed_capability_model(
        FakeGateway(router=sparse_router), _DESCRIPTION, now=_NOW
    )
    names = {e.data["name"] for e in result}
    assert names == {"Risk & Compliance", "Compliance Management"}


async def test_seed_carries_the_prompt_as_provenance() -> None:
    result = await seed_capability_model(
        FakeGateway(router=_starter_router), _DESCRIPTION, now=_NOW
    )
    for entry in result:
        assert entry.source.file == "capability-seed"
        assert _DESCRIPTION in entry.source.location
        [evidence] = entry.data["evidencedBy"]
        assert evidence["source"] == "capability-seed"
        assert _DESCRIPTION in evidence["location"]


def test_prompt_carries_the_description_and_the_three_tiers() -> None:
    prompt = build_seed_prompt(_DESCRIPTION)
    assert _DESCRIPTION in prompt
    # The three-tier shape the grid renders (ADR-0010): domains → capabilities → functions.
    for expectation in ("Level 1", "Level 2", "Level 3"):
        assert expectation in prompt
