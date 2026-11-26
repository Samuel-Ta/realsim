"""What every 2D engine provides, and the registry."""

from collections.abc import Callable
from dataclasses import dataclass, field

from pydantic import BaseModel

from .figure import Control, Figure


@dataclass(frozen=True)
class Slider:
    id: str
    label: str
    unit: str
    min: float
    max: float
    step: float


@dataclass(frozen=True)
class Engine:
    name: str
    title: str
    description: str
    sections: tuple[str, ...]  # curriculum sections it teaches
    params: type[BaseModel]  # SI inputs with defaults
    solve: Callable[[BaseModel], Figure]
    sliders: tuple[Slider, ...] = ()
    choices: dict[str, tuple[tuple[str, str], ...]] = field(default_factory=dict)  # choice parameters: id -> (value, label)
    presets: tuple[tuple[str, dict], ...] = ()  # (label, params) starting points
    choice_labels: dict[str, str] = field(default_factory=dict)  # a heading for a choice parameter

    def controls(self, p: BaseModel) -> list[Control]:
        return [Control(id=s.id, label=s.label, unit=s.unit, min=s.min, max=s.max, step=s.step, value=float(getattr(p, s.id))) for s in self.sliders]

    def run(self, raw: dict) -> Figure:
        p = self.params.model_validate(raw)
        fig = self.solve(p)
        fig.controls = self.controls(p)
        return fig
