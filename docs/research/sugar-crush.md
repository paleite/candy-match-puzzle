# Sugar Crush

The post-win sequence follows the supplied static Flash-client investigation of Last Blast. Runtime parity with Flash or current mobile clients remains unverified.

- A win with moves or an unlocked special enters Sugar Crush. Existing specials trigger one at a time after the intro and resolve through the normal damage, transport and cascade rules.
- Order and Jelly Order award 3,000 points per unused move. Up to `ceil(moves ^ 0.85)` plain unlocked candies become alternating vertical and horizontal stripes, using the seeded game RNG. The countdown distributes conversions over the remaining moves. When no eligible candy exists the move still scores.
- Light up retains unused moves and skips move points and conversions, following the supplied Flash finding. All modes trigger remaining unlocked specials.
- The result records the original unused move count and the final post-bonus score and stars. Resolution completes before playback, so saving the win does not depend on animation completion.
- Campaign star thresholds include provisional allowances of 10% and 20% of the move budget at 3,000 points per move for two and three stars respectively. These are starting values for playtest calibration. Light up keeps its existing thresholds.
- Older level JSON defaults to Order. The level editor exposes the mode explicitly.

The intro and post durations use the cited 40 and 30 Flash ticks at 30 ticks per second for presentation. Countdown pacing is calibrated locally. The domain scheduler uses its own integer ticks and stays independent of playback.
