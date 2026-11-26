# RealSim: Devpost submission text

**Project name:** RealSim
**Tagline:** A physics lab for students who don't have one: live 3D experiments, narrated explainers, and real measurements with honest error bars.
**Track:** Education

## Inspiration

Most students meet physics as equations on a page. Schools in many places have little or no lab
equipment, so "a block slides when the ramp is steep enough" or "a lens turns the image upside down" stays an abstract sentence.
Science channels on YouTube show how much a good visual explanation helps: a real object cut open on a desk, the invisible physics
glowing on top, a camera that moves in close. We wanted that kind of explanation, joined to a lab the student can actually change,
and to their own real experiment, without anyone needing a lab.

## What it does

- **Ask it like you'd ask a teacher.** A student types a physics problem in plain English. RealSim works out what kind of problem
  it is, reads its values (checking each one against the text), solves it with a physics engine, and builds it as a 3D lab with
  the forces drawn to scale and a step-by-step lesson.
- **A dozen live labs.** Pendulum, lenses and mirrors, electric fields, standing waves, orbits, a gas in a cylinder, projectiles,
  an Atwood machine, a ballistic pendulum, circuits, a block on a ramp, and the coin and feather in a vacuum tube. Move a
  slider and the experiment changes in front of you, with every timing and distance from the physics engine.
- **"Explain it."** Every lab has a short explainer film: real-looking objects cut open on a desk, glowing physics, a moving camera
  with macro close-ups, big captions a few words at a time, and Dr. Toby, our cat-scientist tutor, narrating with a natural voice.
  The explainers teach the idea, not the arithmetic.
- **Ask Dr. Toby "why".** A student types a question ("Why does a longer pendulum swing slower?") and gets a film cut for it: the
  AI picks the explainer and the scenes that answer it and rewrites Dr. Toby's lines around the question, while code checks every
  line (no numbers, short, in story order) and declines questions no experiment covers.
- **Measure the real thing.** Film a ball rolling off a table with a phone. RealSim tracks the ball, measures g and the launch
  speed with honest uncertainties, compares them with the prediction, and an AI investigator, limited to the evidence, suggests
  what explains any gap. On a real lab video filmed at 400 fps it measured g = 9.71 ± 0.35 m/s², and the launch speed agreed
  within 2% with the video author's own analysis.

## How we built it

- **Physics engine (Python, FastAPI, NumPy, SciPy):** each experiment is a model that turns inputs into results and a timeline;
  every number on screen comes from here. The video lab uses OpenCV tracking, `curve_fit` and full error budgets.
- **3D (React, TypeScript, three.js, React Three Fiber):** the labs and explainers share one look: cut-away objects, studio
  lighting, depth of field and glow. An explainer is a list of shots (camera move, caption, cue) played over a scene that reads
  the engine's values; the same scene becomes the live lab when the sliders drive it.
- **Dr. Toby:** a 2D vector drawing (SVG rig: head, ears, eyes, brows, pencil arm, tail) with six drawn mouth shapes. He
  lip-syncs to his voice (mouth shape from the letter being spoken, opening from its loudness) and is animated live.
- **Voice:** Piper, a free neural text-to-speech model running locally, with the next line fetched ahead so it never waits.
- **AI in the product:** one module behind a provider switch: a free local model (Ollama, qwen2.5:3b), Claude, or off.

## How we used AI

- **In the app:** the AI chooses and words the explainer film for a student's own "why" question, reads problems into values, writes the tutor's explanations and ranks causes in the investigator. It never
  computes physics, and code checks everything it returns: a value that isn't in the problem is dropped, a cause with no evidence is
  removed, and numbers that aren't in the evidence are flagged.
- **Dr. Toby** is a 2D drawing made with Claude as our coding assistant (an earlier 3D version came from Tripo); **his voice** is Piper.
- **While building:** we used Claude (Anthropic) as an AI coding assistant, in Claude Code and the Claude app. It wrote and refactored
  large parts of the code under our direction (the 3D labs and explainer system, the restyled physics lab, the voice endpoint, Dr. Toby's
  2D drawing and lip sync, tests and documentation). We set the goals and the physics rules, chose the designs, and reviewed and tested the results.

## Challenges we ran into

- **Making it look real without faking the physics.** The explainers had to look like a polished science video, but every motion
  in the live labs still has to come from the engine. We split the work: the engine owns the numbers, the scenes only draw them.
- **Making Dr. Toby talk.** He started as a 3D model from an image-to-3D tool: one solid sculpt, coat fused to body. An auto-rigger
  crashed on him, so we rigged him ourselves in Blender, but two attempts at a moving mouth failed (a sculpt has no mouth, jaw or lip
  geometry underneath). So we redrew him in 2D, where talking is swapping six drawn mouth shapes in time with the voice, as cartoons do.
- **Honest error bars in the video lab.** We tested the uncertainty itself: over 300 noisy repeats the truth falls within 1σ about
  68% of the time, as it should. That test caught a real bug where floor frames were fitted as flight.
- **A small local model reasons poorly.** Rather than trust it, we moved the decisions into code and let the model explain.

## Accomplishments that we're proud of

- Twelve experiments, each with a narrated explainer and a 3D lab backed by the physics engine's numbers.
- Explainers that teach a concept clearly in about a minute, with no numbers in the narration.
- A measurement pipeline that agrees with an independent analysis of real footage, with error bars that are tested, not assumed.

## What we learned

- Explaining the idea first, and the calculation second, makes physics far easier to follow.
- An AI is most useful when code does the deciding and the model does the explaining.
- Match the medium to the job: an AI-generated 3D sculpt can take a body rig but not a face rig, so a character who must talk is better drawn in 2D.

## What's next

- A camera that follows the action in the tall experiments, such as the falling balls.
- The student's own numbers in the films made for their questions, straight from the engine.
- A tutor character built for animation from the start, with a real mouth and expressions.
- A teacher view that collects a whole class's experiments.

## Built with

python, fastapi, numpy, scipy, opencv, react, typescript, vite, three.js, react-three-fiber, gsap, svg, piper, ollama, claude, pytest
