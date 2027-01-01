export interface Extreme {
  time: number;
  level: number;
  type: "H" | "L";
}

export function matchTideEvents(reference: Extreme[], model: Extreme[], windowMs: number) {
  const dtMinutes: number[] = [];
  const dhMeters: number[] = [];
  for (const type of ["H", "L"]) {
    const candidates = model.filter((event) => event.type === type);
    let next = 0;
    for (const event of reference.filter((event) => event.type === type)) {
      while (next < candidates.length && candidates[next].time < event.time - windowMs) next++;
      if (next === candidates.length) break;

      // Match the nearer of the next two same-kind turns. A tie keeps the earlier turn.
      let best = next;
      if (
        next + 1 < candidates.length &&
        Math.abs(candidates[next + 1].time - event.time) <
          Math.abs(candidates[next].time - event.time)
      )
        best++;
      const match = candidates[best];
      if (Math.abs(match.time - event.time) > windowMs) continue;
      next = best + 1;
      dtMinutes.push((match.time - event.time) / 60000);
      dhMeters.push(match.level - event.level);
    }
  }
  const matched = dtMinutes.length;
  return {
    matched,
    missed: reference.length - matched,
    extra: model.length - matched,
    dtMinutes,
    dhMeters,
  };
}

const hour = 3_600_000;

// The December 2026 regression baselines are recorded in the engine's extremes report.
export function checkReferenceWindow(
  events: { time: number }[],
  start: number,
  end: number,
  label: string,
) {
  const first = events[0]?.time;
  const last = events.at(-1)?.time;
  if (
    events.length < (end - start) / (24 * hour) ||
    first === undefined ||
    last === undefined ||
    first < start ||
    last > end ||
    first - start + end - last > 36 * hour ||
    events.some((event, index) => index > 0 && event.time - events[index - 1].time > 36 * hour)
  ) {
    throw new Error(
      `${label}: ${events.length} reference events do not cover ${new Date(start).toISOString()} to ${new Date(end).toISOString()}`,
    );
  }
  const day = 86_400_000;
  const dates = new Set(events.map(({ time }) => Math.floor(time / day)));
  for (let date = Math.floor(start / day); date < end / day; date++) {
    if (!dates.has(date))
      throw new Error(
        `${label}: no reference turns on ${new Date(date * day).toISOString().slice(0, 10)}`,
      );
  }
}

export function checkEventCoverage(
  label: string,
  matched: number,
  reference: number,
  model: number,
  floor: number,
) {
  if (matched === 0 || matched < floor * reference || matched < floor * model) {
    throw new Error(
      `${label}: matched ${matched} of ${reference} reference and ${model} model events (minimum ${100 * floor}%)`,
    );
  }
}
