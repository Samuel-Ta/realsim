# Third-party test videos

Real footage used to test RealSim beyond synthetic videos. The video files are not committed (see `.gitignore`);
download them into the folders below. `backend/tests/test_real_videos.py` skips any that are missing.

## serc_tennis/video_clip_tennis_ball.v3.mov

- **What:** a tennis ball bounced across a stage, 1280×720, 29.97 fps (the video's caption says 30 fps).
  Scale in the shot: "Distance between posts 2.7 ± 0.1 m".
- **Source:** Peter Bohacek, Direct Measurement Videos, via SERC at Carleton College:
  https://serc.carleton.edu/details/files/26451.html
  (download: https://serc.carleton.edu/download/files/26451/video_clip_tennis_ball.v3.mov)
- **Licence:** Creative Commons Attribution-NonCommercial-ShareAlike 3.0. © 2012 Peter Bohacek. Credit him
  if any frame of it appears in the demo or write-up.
- **Marks used in the test** (video pixels): post bases (433.5, 608) and (915.5, 608) as the ruler ends,
  2.7 ± 0.1 m apart; floor at y = 608; the "launch" mark at x = 150, before the main arc; ball colour sampled
  at (794, 307) in frame 31.
- **Limits:** this is a bounce, not a launch off a table, so the horizontal-launch checks don't apply. Whether
  the ball moves in the posts' plane is unknown.

## tracker_mechanics/*.mp4 (Tracker "mechanics_videos.zip")

- **Source:** the Open Source Physics Tracker website, "Sample videos":
  https://opensourcephysics.github.io/tracker-website/download/mechanics_videos.zip (2.2 MB; the page says 7.3 MB).
  Unzip the `.mp4` files into `tracker_mechanics/`.
- **Licence:** none stated for the videos (Tracker itself is GPL). `WhichLandsFirst.mp4` is marked
  "© 1999 Flashmedia". **Use for local testing only, not in the demo or write-up.**
- **Used in tests:** `WhichLandsFirst.mp4` (320×240, 30 fps, 15 frames: one ball dropped, one launched
  horizontally to the left at the same moment) and `BallTossOut.mp4` (634×480, 30 fps: a white ball tossed
  upwards in front of a white striped rod). No scale is in either shot, so the tests check only scale-free
  results: which ball is followed, direction of travel, fit scatter and launch angle.

## commons_rhetos/zeitsymmetrie.webm

- **What:** a red ball thrown straight up in front of a board marked 0-75 (apparently cm), with an on-screen stopwatch.
  Split-screen (forward and reversed); use the left half. 1920x1080.
- **Source:** "Zeitsymmetrie (senkrechter wurf)", Wikimedia Commons, by Rhetos:
  https://commons.wikimedia.org/wiki/File:Zeitsymmetrie_(senkrechter_wurf).webm
  (download: https://upload.wikimedia.org/wikipedia/commons/1/10/Zeitsymmetrie_%28senkrechter_wurf%29.webm)
- **Licence:** the Commons page says CC BY-SA 4.0; the video's closing card says CC BY 4.0, credit Mathe-AC Lernwerkstatt
  Aachen. If used, credit both and keep to the stricter terms (CC BY-SA 4.0).
- **Timing trap:** the file says 60 fps, but it is slowed about 10x: 1.655 ms of stopwatch per video frame. Each original
  frame (apparently 25 fps) is held for about 24 video frames, with an uneven 20/30 cadence. Trusting the file gives
  g = 0.1 m/s².
- **Result, by hand:** about g = 10.5 +- 0.2 m/s² with the board's scale and the 25 fps reading, about 7% high. The ball flies
  in front of the board, nearer the camera, which could explain that; this clip can't confirm it. It is a test of tracking,
  not a measurement of g.
- **Not usable through the app:** a vertical throw has no horizontal launch.

## commons_rhetos/ballistische_kurve.webm

A crumpled paper bag against a grid, 1920x1080, by Rhetos (Wikimedia Commons, CC BY-SA 4.0). Not used: not a ball, and the
editor draws white dots over the path, which confuse tracking.

## shpigler_cart/cart.mp4: a real horizontal launch (the best clip)

- **What:** a steel ball rides on a small cart, the cart stops, and the ball flies off horizontally into a target cart. Fixed
  camera, blue background, rulers in the shot. 1404x420, 281 frames.
- **Source:** "Tracker analysis of a ball launched horizontally into a cart", Shabtai Shpigler, on ComPADRE:
  https://www.compadre.org/portal/items/detail.cfm?ID=16203
  Download: https://www.compadre.org/osp/document/ServeFile.cfm?ID=16203&DocID=5666&TrackerSet=1 (a .trz, which is a zip).
  Unzip `videos/HaMnmFT.mp4` to `shpigler_cart/cart.mp4`.
- **Licence:** Creative Commons Attribution-NonCommercial-ShareAlike 3.0, rights holder Shabtai Shpigler. Credit him if any of it
  appears in the demo or write-up. Check the hackathon's rules against the non-commercial and share-alike terms.
- **Timing trap:** recorded at 400 fps (the on-screen label and the author's Tracker file agree); the file says 25 fps. Enter 400 as
  the real frame rate.
- **Scale:** the author's calibration stick: 0.6 m from x = 393.7 to x = 1314.4 along the bottom ruler (1534 px/m). Tracker's y values
  sit about 11 px above this file's as OpenCV decodes it; the x values match.
- **Marks:** ball (832, 187) in frame 120; ruler ends (393.72, 400) and (1314.41, 400), 0.6 +- 0.001 m; launch edge (415, 65); floor,
  meaning the target track, (1000, 360).
- **Result:** g = 9.71 +- 0.35 m/s²; v0 = 1.93 m/s (the author's Tracker points: 1.90 m/s). The ball is shiny, so RealSim tracks it by
  motion. Its "floor" is the target track, not a floor, so the landing distance isn't meaningful here.
