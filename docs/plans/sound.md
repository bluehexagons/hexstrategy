# Procedural sound

**Status** · In progress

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

## Verification

Check synthesized samples, event priority, zoom gains and mute behavior with Vitest.
Use the development preview to exercise running and paused worlds, desktop and touch
controls, preference persistence, and play without audio support.

The first pass added board sounds and the speaker switch. Chromium confirmed that a paused
pulse used more gain with each increase in camera scale, active worlds played panned effects,
and muting persisted through a reload. The compact touch layout supported muting and
unmuting. A browser session without Web Audio or local storage could still start and pulse a world.
