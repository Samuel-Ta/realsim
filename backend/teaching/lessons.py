"""Building lessons: sequences of actions, written by code from the worked solution."""

from itertools import count

from .actions import ActionParams, EducationalAction


class LessonBuilder:
    def __init__(self) -> None:
        self.actions: list[EducationalAction] = []
        self._n = count(1)

    def add(self, type: str, target: str | None = None, say: str = "", duration: float = 1.0, **params) -> "LessonBuilder":
        clock = params.pop("clock", "lesson")
        start = params.pop("start", None)
        on_event = params.pop("on_event", None)
        self.actions.append(
            EducationalAction(
                id=f"a{next(self._n)}", type=type, target=target, say=say, duration=duration, clock=clock, start=start, on_event=on_event,
                params=ActionParams(**params),
            )
        )
        return self

    def dump(self) -> list[dict]:
        return [a.model_dump(exclude_none=True) for a in self.actions]
