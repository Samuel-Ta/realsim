"""Every test keeps its remembered answers in its own temporary folder, never in backend/cache/."""

import pytest

import remember


@pytest.fixture(autouse=True)
def _fresh_memory(tmp_path, monkeypatch):
    monkeypatch.setattr(remember, "FOLDER", tmp_path / "asked")
