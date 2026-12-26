# Procedural sound

**Status** · Done

## Goal

Make cell actions, nearby changes in the world and interface commands easy to recognize by
ear. Zooming out should soften the world while the interface stays clear. Busy ticks and large
selections must stay comfortable to hear. Sound must work independently of the world clock,
simulation randomness and saves.

## Passes

1. Synthesize short effects in the browser, mix visible events at the current camera scale,
   and give a successful command one audible response. Add a remembered sound switch to
   the title and pause menus.
2. Cover menu navigation, selection and HUD commands across input methods. Check that a
   shortcut and its button give the same feedback and that automatic updates stay quiet.
3. Review rapid gestures, device startup and failure, menu routing and repeated world sounds.
4. Give players separate control of world and interface volume. Distinguish quieter events and
   make rainfall audible near the camera. Verify that weather sounds stop with the world.

## Verification

Check synthesized samples, event priority, zoom gains and mute behavior with Vitest.
Use the development preview to exercise running and paused worlds, desktop and touch
controls, preference persistence, and play without audio support.

The first pass (`99709bb`) added board sounds and the speaker switch. Chromium confirmed that a paused
pulse used more gain with each increase in camera scale, active worlds played panned effects,
and muting persisted through a reload. The compact touch layout supported muting and
unmuting. A browser session without Web Audio or local storage could still start and pulse a world.

The second pass added interface sounds. In Chromium, menu navigation, map layers, selection,
and the clock each triggered one cue per activation. Pulsing 16 selected cells produced one
sound. A Web Audio analyser confirmed the change in output level across
the zoom range. Confirmation after unmuting waits for the audio device to resume.

The follow-up review of `99709bb` and `5a780f4` found that a failed audio source could
interrupt selection, repeated zoom reversals could exhaust playback capacity, and lineage
location played two cues. Chromium reproduced each issue and verified the fixes. A delayed
device also played the first menu navigation sound after startup. These fixes shipped in
`6a85352`.

The last pass added separate world and interface levels, local rain, and cues for smaller
events such as salt crystallizing and motes fading. Chromium verified keyboard and touch
volume changes and restored the levels on reload. With seed 116, rain fell silent over dry
terrain, on pause and in the menu. With seed 35, a landing used the animated mark's 180 ms
delay and played immediately with reduced motion.

See the [field guide](../field-guide.md) and [rendering and input notes](../architecture.md#rendering-and-input).
