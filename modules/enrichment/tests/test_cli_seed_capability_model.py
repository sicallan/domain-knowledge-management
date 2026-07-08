"""The ``dkm_enrichment seed-capability-model`` CLI — the Seed leg of Feature 11 (#91).

Asks the LLM for a starter capability model and writes it as seeded ``ReferenceCapability``
JSONL for the existing loader. ``--existing`` makes a re-seed an additive merge (present
nodes skipped, the existing file never touched); ``--fake`` swaps in a small deterministic
starter so the plumbing runs with no key (CI / QUICKSTART).
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from dkm_enrichment import cli
from dkm_enrichment.gateway.fake import FakeGateway
from dkm_enrichment.models import JsonlEntry, LLMOptions, SourceProvenance
from dkm_enrichment.schema_validation import SchemaValidator

_DESCRIPTION = "mid-to-large asset manager, incl. stewardship & ESG"

_SRC = SourceProvenance(
    file="curated-spine.jsonl", location="§1", fetchedAt="2026-01-01T00:00:00.000Z",
    sourceAuthority="operational",
)

_STARTER: dict[str, Any] = {
    "domains": [
        {
            "name": "Investment Management",
            "capabilities": [
                {"name": "Portfolio Management", "functions": [{"name": "Rebalancing"}]},
            ],
        },
        {
            "name": "Risk & Compliance",
            "capabilities": [{"name": "Compliance Management"}],
        },
    ]
}


def _starter_router(_p: str, _s: dict[str, Any], _o: LLMOptions) -> dict[str, Any]:
    return _STARTER


def _ref(eid: str, name: str, level: int, parent: str | None = None) -> JsonlEntry:
    data: dict[str, Any] = {"name": name, "level": level, "framework": "BIZBOK"}
    if parent is not None:
        data["parent"] = parent
    return JsonlEntry(
        id=eid, type="ReferenceCapability", version="1.0.0", source=_SRC,
        confidence=1.0, extractedAt="2026-01-01T00:00:00.000Z", data=data,
    )


def _read(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def test_seed_writes_a_seeded_reference_spine(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    out = tmp_path / "seeded-spine.jsonl"
    monkeypatch.setattr(cli, "build_gateway", lambda *, fake: FakeGateway(router=_starter_router))

    rc = cli.main(["seed-capability-model", _DESCRIPTION, "--out", str(out)])
    assert rc == 0

    records = _read(out)
    assert len(records) == 5  # 2 domains + 2 capabilities + 1 function
    assert all(r["type"] == "ReferenceCapability" for r in records)
    assert all(r["data"]["provenance"] == "seeded" for r in records)


def test_seed_merges_additively_against_an_existing_spine(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    existing = tmp_path / "spine.jsonl"
    existing_entries = [
        _ref("ref-im", "Investment Management", 1),
        _ref("ref-pm", "Portfolio Management", 2, "Investment Management"),
    ]
    existing.write_text("\n".join(e.to_jsonl() for e in existing_entries) + "\n", encoding="utf-8")
    before = existing.read_text()

    out = tmp_path / "seeded-spine.jsonl"
    monkeypatch.setattr(cli, "build_gateway", lambda *, fake: FakeGateway(router=_starter_router))
    rc = cli.main(
        ["seed-capability-model", _DESCRIPTION, "--out", str(out), "--existing", str(existing)]
    )
    assert rc == 0

    names = {r["data"]["name"] for r in _read(out)}
    # Present nodes skipped; their new children and the new domain still arrive.
    assert names == {"Rebalancing", "Risk & Compliance", "Compliance Management"}
    # The existing spine file is never touched — additive means additive.
    assert existing.read_text() == before


def test_seed_fake_flag_needs_no_key_and_yields_a_coherent_starter(tmp_path: Path) -> None:
    out = tmp_path / "seeded-spine.jsonl"
    rc = cli.main(["seed-capability-model", _DESCRIPTION, "--out", str(out), "--fake"])
    assert rc == 0

    records = _read(out)
    assert records, "the deterministic fake starter must produce a non-empty spine"
    validator = SchemaValidator()
    for record in records:
        outcome = validator.validate_entry(record["type"], record["data"])
        assert outcome.valid, f"{record['id']}: {outcome.error}"

    # The tree is coherent: every L2 parents an emitted L1, every L3 an emitted L2.
    by_level: dict[int, set[str]] = {1: set(), 2: set(), 3: set()}
    for record in records:
        by_level[record["data"]["level"]].add(record["data"]["name"])
    for record in records:
        level, data = record["data"]["level"], record["data"]
        if level > 1:
            assert data["parent"] in by_level[level - 1]


def test_seed_gives_the_model_room_for_a_full_starter(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A starter model outgrows the 4096-token default (field-measured: a real seed runs
    past 8k output tokens); a truncated tool call parses as an empty result and silently
    seeds nothing — so the CLI must raise the response window."""
    seen: list[int] = []

    def recording_router(_p: str, _s: dict[str, Any], opts: LLMOptions) -> dict[str, Any]:
        seen.append(opts.maxTokens)
        return _STARTER

    out = tmp_path / "seeded-spine.jsonl"
    monkeypatch.setattr(
        cli, "build_gateway", lambda *, fake: FakeGateway(router=recording_router)
    )
    assert cli.main(["seed-capability-model", _DESCRIPTION, "--out", str(out)]) == 0
    assert seen == [20000]

    assert (
        cli.main(
            ["seed-capability-model", _DESCRIPTION, "--out", str(out), "--max-tokens", "2048"]
        )
        == 0
    )
    assert seen[-1] == 2048
