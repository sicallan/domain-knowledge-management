"""Structured-output (tool-use) schema for the capability seed generator (Feature 11, #91).

The seeder is handed a one-line business description (e.g. *"mid-to-large asset manager, incl.
stewardship & ESG"*) and returns a starter capability model as a three-tier hierarchy: L1
enterprise domains, each with its L2 capabilities, each with its L3 functions (ADR-0010 — the
curated spine now extends to L3; L4 activities are classified evidence, never seeded). This is
the schema of that structured reply; :mod:`capability_seed` turns each node into a seeded
``ReferenceCapability`` :class:`~dkm_enrichment.models.JsonlEntry` validated against the
canonical ``reference-capability.schema.json``.
"""

from __future__ import annotations

from typing import Any

SEED_RESULT_TITLE = "CapabilitySeedResult"


def _named_node(description: str, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    properties: dict[str, Any] = {
        "name": {"type": "string", "description": "A concise business-architecture name."},
        "description": {"type": "string", "description": "One line on what this covers."},
        **(extra or {}),
    }
    return {
        "type": "object",
        "required": ["name"],
        "additionalProperties": True,
        "description": description,
        "properties": properties,
    }


def build_seed_result_schema() -> dict[str, Any]:
    functions = {
        "functions": {
            "type": "array",
            "description": "The L3 business functions carried out within this capability.",
            "items": _named_node("An L3 business function."),
        }
    }
    capabilities = {
        "capabilities": {
            "type": "array",
            "description": "The L2 business capabilities within this domain.",
            "items": _named_node("An L2 business capability.", functions),
        }
    }
    return {
        "title": SEED_RESULT_TITLE,
        "type": "object",
        "required": ["domains"],
        "properties": {
            "domains": {
                "type": "array",
                "description": "The L1 enterprise domains of the described business.",
                "items": _named_node("An L1 enterprise domain.", capabilities),
            }
        },
    }
