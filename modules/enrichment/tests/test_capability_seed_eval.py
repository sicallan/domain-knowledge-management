"""Opt-in real-Claude smoke for the capability seed generator (Feature 11, #91).

The deterministic behaviour of the generator is covered hermetically in
``test_capability_seed.py`` (FakeGateway). This file is the **real-Claude** leg
(``@pytest.mark.llm``, auto-skipped without ``ANTHROPIC_API_KEY`` — never a CI gate): a fixed
prompt must yield a coherent, schema-valid three-tier starter — several L1 domains, every L2
parenting an emitted L1, every L3 parenting an emitted L2, everything marked ``seeded``.
"""

from __future__ import annotations

import os

import pytest

from dkm_enrichment.capability_seed import seed_capability_model
from dkm_enrichment.schema_validation import SchemaValidator

_DESCRIPTION = "mid-to-large asset manager, including investment stewardship and ESG"


@pytest.mark.llm
@pytest.mark.skipif(
    not os.environ.get("ANTHROPIC_API_KEY"),
    reason="ANTHROPIC_API_KEY not set — real-Claude seed eval is opt-in",
)
async def test_real_seed_produces_a_coherent_schema_valid_starter() -> None:
    pytest.importorskip("anthropic", reason="install the [llm] extra to run the golden eval")
    from dkm_enrichment.gateway.claude import ClaudeGateway
    from dkm_enrichment.models import LLMOptions

    # A starter model is bigger than one default response window — give it room
    # (field-measured: a real seed runs past 8k output tokens).
    result = await seed_capability_model(
        ClaudeGateway(), _DESCRIPTION, options=LLMOptions(maxTokens=20000)
    )

    by_level: dict[int, set[str]] = {1: set(), 2: set(), 3: set()}
    for entry in result:
        by_level[int(entry.data["level"])].add(str(entry.data["name"]))

    # A real starter has breadth (several domains) and depth (a curated L3 tier — ADR-0010).
    assert len(by_level[1]) >= 3
    assert len(by_level[2]) >= len(by_level[1])  # domains decompose into capabilities
    assert by_level[3], "the seed must reach L3 functions — that is the point of ADR-0010"

    validator = SchemaValidator()
    for entry in result:
        assert entry.data["provenance"] == "seeded"
        outcome = validator.validate_entry(entry.type, entry.data)
        assert outcome.valid, f"{entry.id}: {outcome.error}"
        # The tree is coherent: every non-root node parents an emitted node one level up.
        level = int(entry.data["level"])
        if level > 1:
            assert entry.data["parent"] in by_level[level - 1]
