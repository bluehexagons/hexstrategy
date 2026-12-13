import { describe, expect, it } from "vitest";
import { CellActivity, describeCellEvent } from "./cell-activity";

const origin = { index: 101, column: 5, row: 1 };
const basin = { index: 102, column: 6, row: 1 };
const slope = { index: 198, column: 6, row: 2 };

describe("cell activity", () => {
  it("records both ends of a transfer and groups repeats within the same tick", () => {
    const activity = new CellActivity();
    activity.record("water-flow", 12, origin, basin);
    activity.record("water-flow", 12, origin, slope);
    activity.record("water-flow", 12, origin, basin);
    activity.record("water-flow", 13, basin, origin);

    expect(activity.recent(origin)?.map((event) => describeCellEvent(event, origin))).toEqual([
      "Water flowed from 7.2",
      "Water flowed to 7.2 ×2",
      "Water flowed to 7.3",
    ]);
    expect(activity.recent(basin)?.map((event) => describeCellEvent(event, basin))).toEqual([
      "Water flowed to 6.2",
      "Water flowed from 6.2 ×2",
    ]);
    expect(activity.recent(slope)?.map((event) => describeCellEvent(event, slope))).toEqual([
      "Water flowed from 6.2",
    ]);
  });

  it("keeps five entries per hex and clears the history for a new session", () => {
    const activity = new CellActivity();
    activity.record("pod-drift", 0, origin, basin);
    for (let tick = 1; tick <= 8; tick += 1) activity.record("pulse", tick, origin);

    expect(activity.recent(origin)?.map(({ tick }) => tick)).toEqual([8, 7, 6, 5, 4]);
    expect(activity.recent(basin)?.map(({ tick }) => tick)).toEqual([0]);
    expect(activity.recent(slope)).toBeUndefined();
    activity.clear();
    expect(activity.recent(origin)).toBeUndefined();
    expect(activity.recent(basin)).toBeUndefined();
  });
});

it("describes each side of a reciprocal trade and a pollen delivery", () => {
  const activity = new CellActivity();
  activity.record("exchange", 2, origin, basin);
  activity.record("pollen", 2, origin, slope);
  expect(activity.recent(origin)?.map((e) => describeCellEvent(e, origin))).toEqual([
    "Pollen carried to 7.3",
    "Traded energy for water with 7.2",
  ]);
  expect(activity.recent(basin)?.map((e) => describeCellEvent(e, basin))).toEqual([
    "Traded water for energy with 6.2",
  ]);
});
