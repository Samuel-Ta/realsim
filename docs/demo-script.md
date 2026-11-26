# RealSim: demo video script (about 4½ minutes; the limit is 6)

**Record:** Windows key + Alt + R (Xbox Game Bar) records the browser window with system sound, so Dr. Toby's voice is captured.
Or use OBS. Record at 1920×1080 if you can, the browser full screen (F11). Speak over it with a headset mic, or record your
voice-over afterwards. **Upload:** YouTube → Upload → Visibility **Unlisted** (or Public), then paste the link into Devpost.

**Before recording:** backend and frontend running, voice working (press "Explain it" once to warm it up), Ollama running if you
show a typed question. Close other tabs and notifications.

The judges score five things equally: the problem, the use of AI, whether it works, what you learned, and the presentation. The
script touches each one.

| Time | Screen | You say |
| ---- | ------ | ------- |
| 0:00 | Home page, slow scroll | "Most students learn physics from equations on a page. Many schools have no lab. RealSim is a physics lab for students who don't have one." |
| 0:15 | Click into the pendulum lab; the live 3D pendulum swinging | "Every experiment is a live 3D lab." |
| 0:22 | Drag the length slider: the pendulum gets longer and slower | "Make the string longer, and it swings slower. Every motion here comes from our physics engine, not from an animation." |
| 0:40 | Press **Explain it**; let Dr. Toby's explainer play for about 40 s, no talking over it | (stay quiet: let the explainer speak) |
| 1:20 | Back to the live lab | "That's Dr. Toby. Each lab has a short explainer like this. It teaches the idea first and leaves the numbers out of the story." |
| 1:30 | Open "The numbers" drawer | "When you want the numbers, they're here, straight from the engine." |
| 1:40 | Two more labs, 10 s each: lens (image flips), Atwood or gas | "There are twelve: lenses, fields, waves, orbits, gas, projectiles, circuits and more." |
| 2:05 | Home → type a problem, e.g. "A 2 kg block rests on a 30 degree ramp with a friction coefficient of 0.4. Does it slide?" | "You can also just ask, like you'd ask a teacher." |
| 2:20 | The reader's values, then the 3D ramp lab and lesson steps | "An AI reads the numbers out of the question, and code checks every one against the text. Then the physics engine solves it, and the lesson walks through why." |
| 2:50 | Toggle the forces / step through 2–3 lesson steps | "The arrows are drawn to scale from the engine's forces. The AI chooses what to say; it never computes the physics." |
| 3:10 | Video lab: a sample video, tracked, with the comparison table | "And when a student has a phone, they can measure the real thing. RealSim tracks the ball and measures gravity with honest error bars. On a real lab video, it agreed with the author's own analysis within 2%." |
| 3:40 | Back to an explainer with Dr. Toby talking | "How we used AI: a local model reads problems and explains; Piper gives Dr. Toby his voice, and he lip-syncs to it as a 2D drawing. We built RealSim with Claude as a coding assistant, and we kept one rule: physics is code, never the AI." |
| 4:05 | Home page | "What we learned: explain the idea first, and the calculation second. Next: explainers for any question a student asks. RealSim: where textbook physics meets the real world." |

**Be accurate on camera:** say the measurement result is on a third-party video if you show it, and credit it on screen
("Video: Shabtai Shpigler, ComPADRE, CC BY-NC-SA 3.0").
