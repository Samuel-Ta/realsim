# RealSim: demo video script (about 2½ minutes)

Record the screen at 1280×800 or larger, with the browser zoomed so the plot fills the frame. Cut the waiting
time while the local AI thinks; say so on screen ("sped up").

**Before recording**
- Film 3 or more real throws (see "Filming" in the README). Use one set-up: a ball rolling down a short ramp
  and off the table, with the camera fixed.
- Measure the ramp's vertical drop and the table height with a tape measure.
- Have the problem text ready, for example: "A ball rolls down a ramp that drops 10 cm, then off a 78 cm high table.
  Where does it land?"

| Time | Screen | Voice-over |
| ---- | ------ | ---------- |
| 0:00 | Title, then the real throw in slow motion | "Every physics student solves this problem. Almost nobody checks it against reality. RealSim does." |
| 0:12 | Type the ramp problem, then click Read problem | "I type the problem in plain English. An AI reads out the numbers, and only the numbers: code checks that each value is really in the text." |
| 0:25 | Parameter panel and ramp note; replay at ¼ speed | "The prediction comes from the equations, not the AI. Notice the ramp: a sliding block would leave at 1.40 m/s, a rolling ball only 1.18, about 15% slower. The plot uses the rolling model." |
| 0:45 | Upload the video, mark 3 points with the magnifier, pick the ball | "Now the real experiment, filmed on my phone propped on some books. No ruler: I mark the ball, the table edge and the floor, and say which ball it is." |
| 1:00 | Track ball; the plot fills with orange dots and the dashed fit | "RealSim tracks the ball in every frame and fits the flight. Measured g: [value ± uncertainty]." |
| 1:10 | Add 2 more trials and show the Compare table | "Three throws. Each prediction sits next to the measurement, with the difference in standard deviations. [Rolling-vs-sliding result.]" |
| 1:30 | Checks list and the uncertainty budget | "Automatic checks: is the launch horizontal, was the phone side-on, how good is the tracking? RealSim corrects a crooked phone and says how much that widens the uncertainty." |
| 1:45 | Investigate the gap (sped up) | "The investigator sees only this evidence. Each cause cites what supports it, and 'likely' needs real evidence: the AI suggests, it doesn't decide." |
| 2:05 | Ask a follow-up: "Could my phone's angle have caused this?" | "Students can ask follow-ups, and the answers stay grounded." |
| 2:15 | Run a sample video; its truth is shown next to the measurement | "And because every measurement claim is tested against synthetic videos with known answers, the error bars are honest." |
| 2:25 | Logo and tagline | "RealSim: where textbook physics meets the real world." |

**Fallbacks**
- If a real video tracks badly, film again with a brighter ball or better light. Don't demo a broken trial.
- If the local AI is slow, record the investigation separately and splice it in. Or set
  `REALSIM_LLM_PROVIDER=anthropic` for the recording, if a key is available.
