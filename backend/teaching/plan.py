"""Choosing how to teach a question: written by code from the question type and the solved scene.

The reader (an LLM) only says what kind of question it is; this module decides the teaching strategy,
and every stage it lists refers to something that exists in the scene (a prediction, a worked step,
a graph, the sliders), so the plan can never promise something RealSim can't show.
"""

from simulation.scene import SceneGraph


def _stage(id: str, title: str, detail: str) -> dict:
    return {"id": id, "title": title, "detail": detail}


def learning_plan(question_type: str, scene: SceneGraph, has_inputs: bool = True) -> dict:
    ed = scene.educational
    asks = [p for p in ed.predictions if p.get("kind") != "check"]
    checks = [p for p in ed.predictions if p.get("kind") == "check"]
    key_steps = [s for s in ed.steps if s.key]
    stages: list[dict] = []
    if question_type == "conceptual":
        strategy = "predict, observe, explain"
        if asks:
            stages.append(_stage("predict", "Predict", asks[0]["question"]))
        stages.append(_stage("observe", "Watch it happen", "Play the simulation and watch the motion."))
        if key_steps:
            stages.append(_stage("explain", "Connect it to the equations", " → ".join(s.title for s in key_steps)))
        if ed.graphs:
            stages.append(_stage("graph", "Read the graph", ed.graphs[0].title))
        if has_inputs:
            stages.append(_stage("explore", "Change the conditions", "Move the sliders and compare with the ghost of the last run."))
        if checks:
            stages.append(_stage("check", "Check your understanding", checks[0]["question"]))
    else:
        strategy = "model, solve, verify"
        stages.append(_stage("model", "Model the situation", "The forces and what the problem gives."))
        if key_steps:
            stages.append(_stage("solve", "Solve step by step", " → ".join(s.title for s in key_steps)))
        stages.append(_stage("observe", "See the result", "Play the simulation."))
        if asks:
            stages.insert(0, _stage("predict", "Predict", asks[0]["question"]))
        if has_inputs:
            stages.append(_stage("explore", "Change the conditions", "Move the sliders and compare with the ghost of the last run."))
    return {"strategy": strategy, "stages": stages}


def formula_plan(solution) -> dict:
    """A worked numerical problem: understand, list what's known, choose the equations, solve, check."""
    stages = [
        _stage("understand", "Understand the question", f"Find the {solution.dump()['target_name']}."),
        _stage("knowns", "List what you know", ", ".join(g["name"] for g in solution.givens) or "nothing stated"),
    ]
    if solution.steps:
        stages.append(_stage("equations", "Choose the equations", " → ".join(s.title for s in solution.steps)))
        stages.append(_stage("solve", "Rearrange and substitute", f"{len(solution.steps)} step{'s' if len(solution.steps) != 1 else ''}"))
        stages.append(_stage("check", "Check the answer", "units, conditions, and substituting back"))
    return {"strategy": "identify, solve, check", "stages": stages}
