# Procedural ecology

**Done**

Generate the entire game from world data and geometry. Keep the dark palette, recognizable
habitats, readable selection and user controls. Decorative work must leave replay and saves intact.

1. Use elevation contours, directional shading and seeded habitat textures at multiple scales.
2. Build inherited anatomy, colony lighting, ecological connections and weather motion.
3. Replace title images with an independent living world. Generate slot maps, world emblems
   and animated portraits. Preserve the save summary index and support reduced motion.

Verify each stage with the project checks, tests and build. Inspect terrain, layer changes and
camera motion at compact and desktop sizes. Check a fresh start, save, Continue, specimen
collection and pause. Check that reduced motion produces still art.

### Completed work

Terrain and close zoom landed in `594a26e` with 118 tests passing. Desktop and compact
checks covered layer switching and close zoom. The second stage (`8eb0c03`) adds inherited geometry,
colored colony lighting, affinity filaments and moving weather details.

The title garden uses a separate seed and clock. Slot maps use the terrain seed, so
opening the menu never has to read a snapshot. Browser checks covered manual save and load,
Continue, compact and desktop menus, and animated and reduced-motion frames for both the
garden and the specimen gallery. At that checkpoint the complete suite passed with 119 tests.
Later work expanded inherited shapes and coupled their appearance to behavior. See
[inherited specializations](specializations.md) for that follow-up.

See [rendering](../architecture.md#rendering-and-input) and the
[field guide](../field-guide.md#habitats-and-forms).
