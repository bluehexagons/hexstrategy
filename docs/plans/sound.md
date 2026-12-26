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

## Soundscape follow-up

Build on the first four passes through `79e3341`. Keep the mix comfortable over long sessions
and give players a way to hear how a habitat and its inhabitants change.

1. Give important events room in a busy mix and soften overlapping repetitions.
2. Blend wind, water and field ambience with local weather as the camera moves.
3. Derive voices from inherited form traits, including pollen contributions.
4. Fade activity near screen edges and position commands over successful cells.
5. Add independent ecology and ambience levels and a quiet mode.
6. Show voice use, event drops and signal levels on demand. Check bounds in a dense world.

Verify camera transitions, paused play, inheritance, settings and diagnostics with deterministic
fixtures and the development preview. Keep sound generation independent of world state changes.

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

The first two soundscape passes (`35fcd29`) added event priorities, overlap control and local ambience.
In Chromium, seed 116 activated all four stereo loops and the output fell silent on pause.
Camera tests covered clouds, wet ground and the contrast between fields and ridges.

The next pair (`e24dac7`) added inherited form voices, archive previews and spatial commands. Chromium
played all three families from a restored archive with keyboard controls. A touch check
covered Listen on a compact screen. Pulses followed the cursor from left to right and a
drag across the middle produced one centered cue for the whole selection.

The final pair split the old World level into three independent controls and added quiet mode
and live readings in World statistics. Chromium restored the old values and remembered later
changes across reloads. A worker now builds the stereo loops off the main thread.

The dense fixture used seed 116 with 720 forms just short of maturity in the middle of the
board, minimum zoom, the default map layer, 1280 × 800 at pixel ratio 1 and normal motion.
The first burst produced one maturity sound and 719 skipped cues. All four layers played
and no effects hit the voice limit through tick 20. A separate test submitted 10,000
candidates and then saturated the eight short voices to verify both counters.

See the [field guide](../field-guide.md) and [rendering and input notes](../architecture.md#rendering-and-input).
