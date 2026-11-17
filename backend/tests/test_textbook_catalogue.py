"""The Ethiopian textbook catalogue: every figure points at a real lab and section, and its lab passes its checks."""

import pytest
from fastapi.testclient import TestClient

import api
from curriculum.ethiopia import BOOKS, FIGURES
from engines.registry import ENGINES
from families.registry import FAMILIES

client = TestClient(api.app)
SECTIONS = {s["id"] for b in client.get("/api/curriculum").json()["branches"] for c in b["chapters"] for s in c["sections"]}


@pytest.mark.parametrize("f", FIGURES, ids=[f.id for f in FIGURES])
def test_each_figure_opens_a_working_lab(f):
    assert f.book in BOOKS and f.section in SECTIONS
    if f.lab.startswith("engine:"):
        fig = ENGINES[f.lab[7:]].run(f.params)
        assert all(c.ok for c in fig.checks), [c.name for c in fig.checks if not c.ok]
    else:
        assert f.lab in FAMILIES


def test_catalogue_api():
    body = client.get("/api/textbook/ethiopia").json()
    assert len(body["figures"]) == len(FIGURES) and "permission" in body["credit"]
