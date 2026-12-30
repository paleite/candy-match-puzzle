# Sugar Crush

The post-win sequence follows the supplied static Flash-client investigation of Last Blast. Runtime parity with Flash or current mobile clients remains unverified.

- A win with moves or an unlocked special enters Sugar Crush. Existing specials trigger one at a time after the intro and resolve through the normal damage, transport and cascade rules.
- Order, Jelly Order and Light up award 3,000 points per unused move. Up to `ceil(moves ^ 0.85)` plain unlocked candies become alternating vertical and horizontal stripes, using the seeded game RNG. The countdown distributes conversions over the remaining moves. When no eligible candy exists the move still scores.
- All modes, including Light up, trigger remaining unlocked specials and the stripes created during the countdown. The earlier Light up exception (keeping unused moves without conversions or move points) was removed so Light up matches the other modes' post-win booster countdown.
- The result records the original unused move count and the final post-bonus score and stars. Resolution completes before playback, so saving the win does not depend on animation completion.
- Campaign star thresholds include provisional allowances of 10% and 20% of the move budget at 3,000 points per move for two and three stars respectively across all modes. These are starting values for playtest calibration.
- Older level JSON defaults to Order. The level editor exposes the mode explicitly.

The intro and post durations use the cited 40 and 30 Flash ticks at 30 ticks per second for presentation. Countdown pacing is calibrated locally. The domain scheduler uses its own integer ticks and stays independent of playback.
