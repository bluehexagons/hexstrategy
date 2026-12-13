import type { SimulationCell, WorldEventKind } from "./simulation";

const RECENT_EVENTS_PER_CELL = 5;

const EVENT_LABELS: Record<WorldEventKind, string> = {
  seed: "New form seeded",
  collect: "Specimen collected",
  clear: "Hex cleared",
  "cache-drop": "Flyer dropped an energy cache",
  "cache-release": "Cache energy released",
  pulse: "Hex pulsed",
  mature: "Form matured",
  "mature-pulse": "Mature form pulsed",
  "egg-laid": "Egg laid",
  hatch: "Egg hatched",
  "pod-formed": "Pod formed",
  "pod-drift": "Pod drifted",
  pod: "Pod opened and released a mote",
  "fruit-grown": "Fruit grew",
  "fruit-eaten": "Roamer ate fruit",
  "husk-drop": "Husk dropped",
  decay: "Organic matter became litter",
  "litter-drift": "Runoff carried litter",
  landing: "Flyer landed",
  splash: "Roamer entered a pool",
  "mote-release": "Source released a mote",
  "mote-trait": "Mote picked up a trait",
  "mote-feed": "Mote sped up growth",
  "mote-fade": "Mote faded",
  "mote-settle": "Mote started a new form",
  "pool-deep": "Pool reached deep water",
  "salt-form": "Salt crust formed",
  "salt-wash": "Salt crust dissolved",
  "flux-release": "Flux form released reserves",
  pollen: "Pollen carried",
  exchange: "Energy traded for water",
  "energy-flow": "Energy flowed",
  "water-flow": "Water flowed",
};

type Site = Pick<SimulationCell, "index" | "column" | "row">;

interface CellEvent {
  readonly kind: WorldEventKind;
  readonly tick: number;
  readonly from: Site;
  readonly to?: Site;
  readonly count: number;
}

export function describeCellEvent(event: CellEvent, cell: Site): string {
  const { kind, from, to, count } = event;
  const outgoing = from.index === cell.index;
  const other = outgoing ? to : from;
  if (kind === "exchange" && other) {
    return `Traded ${outgoing ? "energy for water" : "water for energy"} with ${other.column + 1}.${other.row + 1}${count > 1 ? ` ×${count}` : ""}`;
  }
  const connection = other
    ? ` ${outgoing ? "to" : "from"} ${other.column + 1}.${other.row + 1}`
    : "";
  return `${EVENT_LABELS[kind]}${connection}${count > 1 ? ` ×${count}` : ""}`;
}

export class CellActivity {
  private readonly eventsByCell = new Map<number, CellEvent[]>();

  record(kind: WorldEventKind, tick: number, from: Site, to?: Site): void {
    const event = { kind, tick, from, to, count: 1 };
    this.store(from.index, event);
    if (to && to.index !== from.index) this.store(to.index, event);
  }

  recent(cell: Site): readonly CellEvent[] | undefined {
    return this.eventsByCell.get(cell.index);
  }

  clear(): void {
    this.eventsByCell.clear();
  }

  private store(index: number, event: CellEvent): void {
    const events = this.eventsByCell.get(index);
    if (!events) {
      this.eventsByCell.set(index, [event]);
      return;
    }

    const duplicate = events.findIndex(
      (queued) =>
        queued.tick === event.tick &&
        queued.kind === event.kind &&
        queued.from.index === event.from.index &&
        queued.to?.index === event.to?.index,
    );
    if (duplicate >= 0) {
      const [previous] = events.splice(duplicate, 1);
      events.unshift({ ...event, count: previous!.count + 1 });
    } else {
      events.unshift(event);
      if (events.length > RECENT_EVENTS_PER_CELL) events.pop();
    }
  }
}
