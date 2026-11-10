# RealSim: Devpost write-up (draft)

> Draft for the Devpost submission. Real-footage results use third-party lab videos, credited below; RealSim hasn't yet been
> run on footage filmed by us.

**Tagline:** Where textbook physics meets the real world.

## Inspiration

Every physics student solves "a ball rolls off a table at 1.5 m/s, where does it land?" Few ever check. When they
do, the ball lands somewhere else and the lesson becomes "the experiment went wrong". But the gap between theory
and reality *is* the physics: a rolling ball leaves a ramp about 15% slower than the sliding-block formula says,
the camera is never perfectly level, and every measurement has an uncertainty. We wanted a tool that turns a
phone video into an honest answer to "does theory hold, and if not, why?"

## What it does

RealSim walks a student through four steps:

1. **Predict.** Type a problem in plain English. An LLM extracts the stated values (table height, launch speed,
   ramp height, g) as structured data; code converts units and draws the predicted trajectory. The student can
   edit any value, and every value shows where it came from (problem, assumed, ramp, edited).
2. **Record.** Upload a phone video, propped up side-on, and mark three points with a magnifier: the ball, the table
   edge and the floor. Say which ball it is, and its known size gives the scale. A ruler in the shot is optional and
   makes the result tighter.
3. **Compare.** RealSim tracks the ball in every frame, calibrates pixels to metres, finds the free-flight frames,
   fits the projectile equations and reports **g** and **v₀** with uncertainties. Each prediction is lined up
   against the measurement with a verdict in σ. Automatic checks flag camera tilt, a launch that isn't horizontal,
   noisy tracking and too few frames. Repeat throws are combined as trials.
   **See the physics:** a cartoon of the student's own ball, in its real colour, replays the measured flight with
   gravity and the two parts of its velocity drawn on it, next to a ghost ball following the prediction. The captions
   are generated from the measured numbers.
   **Mystery experiments:** for students with no lab, RealSim makes a labelled simulated experiment that may hide something
   the problem doesn't say: Mars gravity, a slower push, a taller table, a tilted edge, a rotated camera or a slow-motion
   file, or nothing. Students investigate as normal, name the culprit, and the reveal points to the evidence that showed it.
4. **Investigate.** An AI investigator suggests and ranks possible causes for each disagreement, cites the
   evidence behind each one, proposes the next trial and answers follow-up questions.

**RealSim Buddy** is the part you see and hear. It explains with its own animation of the student's throw: it freezes the ball
mid-flight, puts velocity and gravity arrows on it, shows snapshots at equal times (evenly spaced sideways, spreading apart downwards),
adds the textbook's path and points to the biggest gap, speaking as it goes. Beside it, a live description gives the moment in words
and equations with the measured numbers, and one click shows the same drawings on the real footage. Students can ask their own questions out loud or by typing ("why does it speed up as it falls?"), and the answer arrives
as speech and drawing rather than a wall of text. While they mark up a video, it finds the ball and rings it for them.

**On real footage:** a steel ball launched horizontally, from a video by Shabtai Shpigler (CC BY-NC-SA 3.0), filmed at 400 fps.
RealSim measures g = 9.71 ± 0.35 m/s² and a launch speed of 1.93 m/s. The author's own independent analysis of the same clip
gives 1.90 m/s. On a second real clip, with no ruler and three clicks, g = 10.2 ± 0.8 m/s².

## How we built it

- **Backend:** Python, FastAPI, NumPy, SciPy and OpenCV.
  - Tracking: HSV colour threshold, then morphological cleanup, then the largest blob's sub-pixel centroid.
  - Scale: from the ball's known size, or a ruler's two marked ends, each with propagated errors.
  - Camera: a badly placed phone is undone with a virtual side-on view, found from the ball's own path and size.
  - Fitting: `scipy.optimize.curve_fit` on the in-flight frames, with the covariance scaled by the actual scatter.
  - Derived quantities (launch height, launch angle, landing point): Monte Carlo propagation through the fit,
    calibration and origin errors, giving a full error budget.
- **Frontend:** React and TypeScript. The trajectory, measured points and fits are drawn as hand-written SVG at
  equal x/y scale, so the parabola's shape is true to life. Buddy draws its arrows over the real video frames and uses the browser's
  built-in speech recognition and voice.
- **AI:** one module (`llm.py`) behind a provider switch:
  - a free local model through Ollama (qwen2.5:3b);
  - Claude through the Anthropic API;
  - or AI off.
- **Test-driven measurement:** 299 pytest tests. The centrepiece is a synthetic-video generator: a ball on an
  exact parabola, with sensor noise, motion blur and video compression. Every video goes through the full
  pipeline, and the known g and v₀ must come back within the reported uncertainty.

## Keeping the AI honest

The rule was: physics is deterministic code, and the LLM only reads problems and explains results.

- **Problem reader:** every value the model extracts must actually appear in the text. Code finds each number
  with its unit in the problem and checks the model's value against it after SI conversion. A value that was never
  stated (such as a "helpful" g = 9.8) is dropped and listed as missing.
- **Investigator inputs:** it sees only the comparison: values, uncertainties, z-scores, flagged checks, known
  limitations, and candidate causes worked out by code from the evidence.
- **Investigator checks, applied in code:**
  - a cause that cites no real evidence is removed;
  - "likely" requires a disagreeing comparison or a flagged check;
  - when everything agrees, nothing is explained away;
  - numbers that aren't in the evidence are flagged to the student;
  - the summary of what was measured is written by code, so it can never contradict the table.
- **Without AI,** RealSim still lists its own candidate causes.
- **Buddy can't draw wrong physics.** The AI writes only a script: what to say, and which of a few fixed drawing actions goes with it.
  Code draws every arrow and path from the measurement and maps metres onto the footage through the camera correction. Code also
  checks the script: steps pointing at something not in the measurement, or quoting numbers not in the evidence, are removed; questions
  that aren't about the experiment are declined; and a gap shown with no explanation gets a hedged cause from RealSim's own list.
  The student sees whenever this happens. If the AI is off or too slow, a walk-through written by code takes over.

## Challenges we ran into

- **Honest error bars.** We tested the uncertainty itself: over 300 noisy repeats, the truth falls within 1σ about
  68% of the time and within 2σ about 95%, as it should. This test caught a real bug. With noise, the lowest
  tracked point was sometimes the last frame on the floor, which made the code think the ball had left the view
  while falling. Floor frames were then fitted as flight and g came out wildly wrong. Landing is now detected by
  the ball staying low for 3 or more frames, or rising again after a bounce.
- **A small local model reasons poorly.** qwen2.5:3b got directions wrong ("landed further" when it landed
  shorter) and called flagged checks "consistent". Rather than trust a bigger model, we moved facts into code:
  directions in words, candidate causes, the "likely" rule and a summary written by code. The model now ranks and
  explains rather than deciding. Buddy met the same limit. Asked for the capital of France, the model cheerfully answered despite
  being told not to; asked why a ball landed short, it often drew nothing and named no cause. Prompting didn't fix either, so both became
  rules in code. It also ran for four minutes without finishing until we bounded its answers.
- **Real footage is messy.** Synthetic videos passed, so we ran real third-party lab videos. They broke things
  synthetic video never could:
  - orange cardboard posts and their reflections were tracked as the ball;
  - a shiny floor's mirror image seemed to fall on through the floor;
  - a swaying white rod beat a white ball;
  - two identical balls made the tracker swap between them;
  - a scale stated as ±0.1 m was treated as ±0.5 mm, turning standard gravity into a false 6.7σ "disagreement".

  Each became a fix with a test: only moving blobs of the clicked ball's size count; the ball is followed from
  the student's click; points below the floor are rejected; and the ruler's uncertainty is an input.
- **What counts as flight.** The fit must use only free-flight frames: not rolling on the table, not bouncing on
  the floor, and not mis-detections. The fit also rejects outliers and reports which frames it ignored.
- **Students don't own a lab.** Asking for a metre stick, a dark backdrop and a tripod would lose most of them. So
  the ball became the ruler, and a badly placed phone became something to correct. A phone turned 15° from side-on
  made g read 16% high with a tiny error bar, the worst kind of wrong. Now RealSim rebuilds a side-on view from the
  ball's path and apparent size, and its uncertainty always includes how well it knows the camera's angle. That
  honesty costs precision: a ruler reports about 3%, not the 0.6% that silently assumed a perfect camera.

## Accomplishments that we're proud of

- On synthetic videos, including badly placed phones, g comes back within its reported uncertainty: about ±3% with a
  ruler, and about ±5–8% with no ruler at all. Tracking error is about 0.3 px.
- On a real tennis-ball video, with only three clicks and no ruler, g = 10.2 ± 0.8 m/s².
- On a real horizontal launch filmed at 400 fps, g = 9.71 ± 0.35 m/s², and the launch speed is within 2% of the author's own
  independent analysis of that clip.
- The comparison separates "your stated input was wrong" from "the model is wrong". With a wrong stated launch
  speed, the stated-input prediction misses by 26σ; the same model fed the measured inputs agrees to 0.2%.
- A rotated phone is corrected, and a non-horizontal launch flagged, from the flight alone.

- Every mystery case shows up exactly where its explanation says, tested automatically, including "nothing was wrong",
  where everything agrees.

## What we learned

Uncertainty is a feature, not a footnote: students trust a result more when it says "± 0.06" and explains where
that comes from. And an LLM is most useful when code does the deciding and the model does the explaining.

## What's next

- Ramp launches with a ramp-height mark, so the rolling-vs-sliding comparison is measured end to end.
- Pendulum and inclined-plane experiments.
- Lens-distortion correction, and combining several throws to pin down the camera's angle more tightly.
- A teacher view that collects trials from a whole class.

## Credits

Real test footage: Shabtai Shpigler, "Tracker analysis of a ball launched horizontally into a cart" (ComPADRE, CC BY-NC-SA 3.0);
Peter Bohacek, "Tennis ball bounced across stage" (SERC, CC BY-NC-SA 3.0).

## Built with

python, fastapi, numpy, scipy, opencv, react, typescript, vite, ollama, claude, pytest
