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
