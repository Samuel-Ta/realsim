# RealSim: Devpost submission text

**Project name:** RealSim
**Tagline:** Ask why or how, about anything. Dr. Toby answers with a short 3D film, and every number in it comes from real physics code.
**Track:** Education

## Inspiration

Students ask "why?" all the time. Why does a feather fall as fast as a coin without air? Why don't satellites fall down? Why would
I weigh less on the Moon? A textbook answers with an equation, and many schools have no lab to show the real thing. Science channels
on YouTube show how much a good visual answer helps: a real object on a desk, the invisible physics glowing on top, a camera that
moves in close. We wanted that kind of answer for any student's own question, joined to a lab they can change, without anyone
needing a lab, and without an AI making up the physics.

## What it does

- **Ask why, or how.** The home page is one question box. A student types a question in their own words and Dr. Toby, our
  cat-scientist tutor, answers with a short narrated 3D film, then hands them the experiment to try.
- **Twelve ready-made films.** A pendulum, a lens, a circuit, a balloon in the freezer, a guitar string, charges, satellites,
  projectiles, the coin and the feather, a pulley, a ballistic pendulum, a block on a ramp. When one of them answers the question,
  the AI chooses the scenes that matter and rewrites Dr. Toby's lines around the student's question.
- **New films, built for the question.** Some questions no ready-made film covers. Ask "How high could I jump on the Moon?" or
  "Why is my weight different on other planets?" and RealSim builds a new film: four stations on a desk, each topped by a globe
  of its world, running the same experiment side by side (weigh a block, drop a ball, swing a pendulum, or jump) on any of ten
  worlds. The physics engine computes every number from NASA's data for each world, and checks itself against NASA's measured
  gravity, before a single line is written.
- **"What if" films.** Ask "What happens to a pendulum if the string is longer?" or "What if you heat the gas?" and RealSim
  runs that lab three times, changing just that one thing, and films the three setups one after another in the lab's own
  3D scene, with Dr. Toby reading out the engine's numbers and explaining why they changed. Seven labs work this way.
- **A film for any other question.** Ask "How does a TV work?" or "How does a microwave heat food?" and RealSim's film
  director looks the topic up on Wikipedia, then the AI plans a short film from our 3D kit: the object on the desk, cut open
  into labelled parts, invisible waves or particles flowing between things, a dive into its tiny parts. The AI writes a
  plan, never code and never a number; code checks it and builds the 3D scene. About ten to thirty seconds from question
  to film.
- **Try it yourself.** Every film turns into a live 3D lab with the same scene. Change the length, the angle, the gas or the
  world, and every timing and distance comes from the engine.
- **More ways to learn.** Solve a homework problem (an AI reads the values, code checks each one against the text, the engine
  solves it and builds it in 3D), follow the syllabus, or film a real ball rolling off a table and measure gravity from the
  video, with honest error bars.

## How we built it

- **Physics engine (Python, FastAPI, NumPy, SciPy):** each experiment is a model that turns inputs into results; every model
  checks itself (energy conserved, the integrated motion matches the formula, the result matches a known value). The new worlds
  engine computes g = GM/R² from NASA's fact sheets, then checks that g·(1 + 3/2·J₂) − ω²R, the gravity a scale would feel at
  the equator once the world's bulge and spin are counted, matches NASA's measured gravity for all ten worlds.
- **Films (React, TypeScript, three.js, React Three Fiber):** a film is a list of shots (camera move, line, cue) played over a
  scene that reads the engine's values. The same scene becomes the live lab when sliders drive it.
- **The film builder:** code reads the question (which experiment, which worlds); the engine runs it; fixed sentence templates
  are filled with the engine's numbers; the frontend picks a camera for each shot. The AI writes no line of a built film.
- **Dr. Toby:** a 2D vector drawing (SVG rig) with six mouth shapes. He lip-syncs to his voice and listens while you type.
- **Voice:** Google's Gemini text-to-speech (free tier). One request voices a whole film, and code cuts it into lines at the
  pauses. Piper, a free neural voice running locally, takes over when the day's free requests run out.
- **The film director:** Wikipedia's free API for the facts; Google's Gemini (free tier, Flash-Lite first for speed) to name
  the right article and plan the storyboard; Poly Pizza's free low-poly models for real objects; three.js to build it.
- **AI:** Gemini's free tier for the director, and a free local model (Ollama, qwen2.5:3b) for everything else and as the
  backup. Everything still works with the AI off, chosen by keywords instead.

## How we used AI

- **In the app:** the AI plans a new 3D film from a Wikipedia article for any question no film covers, picks the ready-made
  film for a question and rewrites its lines (or says none fits), chooses what a built film shows when the question doesn't say, answers in plain words when no film fits, and reads homework problems into values. It
  never computes physics, and code checks everything it returns: a line with a number in it is replaced, a value that isn't in
  the problem is dropped, and a plain answer loses any sentence with a digit or a unit.
- **While building:** we used Claude (Anthropic) as an AI coding assistant, in Claude Code and the Claude app. It wrote and
  refactored large parts of the code under our direction: the 3D films and labs, the film builder and worlds engine, Dr. Toby's
  2D drawing and lip sync, the homepage, tests and documentation. We set the goals and the physics rules, chose the designs, and
  reviewed and tested the results in the running app.

## Challenges we ran into

- **New films without letting the AI make things up.** A small local model can't write a believable 3D scene, and if it wrote
  the lines it could slip in wrong numbers. So the builder splits the job: code reads the question, the engine computes, fixed
  templates speak, and the camera is ours. The AI only picks among four experiments when the question is unclear.
- **Getting planetary gravity right.** NASA lists Jupiter's gravity as 23.1 m/s², while GM/R² gives 24.8. Both are right: the
  first counts Jupiter's fast spin and its bulge. Our check now models both and matches NASA within the table's rounding for
  every world.
- **Making Dr. Toby talk.** He started as a 3D sculpt with no mouth to move, so we redrew him in 2D, where talking is swapping
  six drawn mouth shapes in time with the voice, as cartoons do.
- **A natural voice on a free tier.** Gemini's voice allows only a few requests a day, so we voice a whole film in one
  request and cut it into lines where Dr. Toby pauses, checking each piece's length against its words. Clips are saved, so a
  film costs one request once, and Piper steps in for whole films when the day's requests are used up.
- **A small local model reasons poorly.** Rather than trust it, we moved the decisions into code and let the model explain.
- **Films for any question, without AI-written code.** Video generators get physics wrong and need huge GPUs, and AI-written
  3D code breaks. So the AI writes a storyboard in a small vocabulary (show, cut open, flow, wave, beam, zoom, glow, spin),
  code repairs it, and our own 3D kit builds it. On the free tier the big models were often busy, so the director starts
  with the fast Flash-Lite model and steps through others.

## Accomplishments that we're proud of

- Any why or how question gets a 3D film: a ready-made one cut for it, one built from a physics template, or one directed
  from scratch from a Wikipedia article.
- Thirteen live labs, each driven by the engine's numbers, and twelve narrated films.
- A worlds engine that matches NASA's measured gravity for all ten worlds, spin included.
- A video lab whose error bars are tested, not assumed, and agree with an independent analysis of real footage.

## What we learned

- Start from the student's question, not from the topic list.
- An AI is most useful when code does the deciding and the model does the explaining.
- A template plus an engine goes further than a free-form generator: the films look designed, and every number is right.

## What's next

- More film templates: collisions, springs, circuits with different parts.
- "What if" films that change two things at once, or that use the student's own numbers.
- A teacher view that collects a class's questions and experiments.

## Built with

python, fastapi, numpy, scipy, opencv, react, typescript, vite, three.js, react-three-fiber, gsap, svg, gemini, wikipedia, piper, ollama, claude, pytest
