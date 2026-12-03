import { createQueryClient, useUpdateConfig } from "../../src/provider.js";
import { cardRange } from "../../src/utils/card.js";
import { currentTimelineQuery } from "../../src/hooks/use-current-station.js";
import { holdRequests } from "../helpers.js";
import { describe, test, expect, vi, inject } from "vitest";
import { act, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { createRef } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { FeatureCollection, Point } from "geojson";
import { StationsMap } from "../../src/components/StationsMap.js";
import { createTestWrapper } from "../helpers.js";

/** A small map, so each view asks the shared test API for few stations and leaves it free for other files. */
function mapWrapper(queryClient?: ReturnType<typeof createQueryClient>) {
  const Provider = createTestWrapper(queryClient ? { queryClient } : {});
  return function MapWrapper({ children }: { children: React.ReactNode }) {
    return (
      <Provider>
        <div style={{ width: 400, height: 300 }}>{children}</div>
      </Provider>
    );
  };
}

// Empty style so the map needs no network to reach a loaded state. Starting MapLibre
// can still take over a second while other test files run in parallel.
const style = { version: 8 as const, sources: {}, layers: [] };
const SEATTLE = { longitude: -122.3393, latitude: 47.6026 };
// One instant for every assertion, so a pin's state can't move between them.
const NOW = Date.UTC(2026, 9, 15, 19, 30);

async function loadedMap(ref: React.RefObject<MapRef | null>) {
  await waitFor(() => expect(ref.current).toBeTruthy(), { timeout: 10000 });
  const map = ref.current!.getMap();
  await waitFor(() => expect(map.isStyleLoaded()).toBe(true), { timeout: 10000 });
  return map;
}

/** Every feature in the pin source, margin included: querySourceFeatures sees only loaded tiles. */
function sourcePins(map: MapLibreMap) {
  const source = map.getSource("sw-stations") as GeoJSONSource;
  return (source.serialize().data as FeatureCollection<Point>).features;
}

/** A tap at a canvas point, as MapLibre's click handler expects it. */
function tap(canvas: HTMLCanvasElement, x: number, y: number) {
  const rect = canvas.getBoundingClientRect();
  const at = { clientX: rect.x + x, clientY: rect.y + y, bubbles: true };
  for (const type of ["mousedown", "mouseup", "click"]) {
    canvas.dispatchEvent(new MouseEvent(type, at));
  }
}

describe("StationsMap", () => {
  test("builds its layers on a north-up camera and reports the bounds", async () => {
    const ref = createRef<MapRef>();
    const bounds: { north: number; south: number; east: number; west: number }[] = [];
    render(
      <StationsMap
        ref={ref}
        mapStyle={style}
        initialViewState={{ longitude: -123, latitude: 48, zoom: 6 }}
        onBoundsChange={(b) => bounds.push(b)}
      />,
      { wrapper: mapWrapper() },
    );

    const map = await loadedMap(ref);
    // The source joins the style a render after it loads.
    await waitFor(() => expect(map.getSource("sw-stations")).toBeTruthy(), { timeout: 10000 });
    for (const id of ["sw-selected", "sw-names", "sw-readings", "sw-readings-tide", "sw-pins"]) {
      expect(map.getLayer(id)).toBeTruthy();
    }
    expect(map.getLayoutProperty("sw-pins", "icon-size")).toEqual([
      "interpolate",
      ["exponential", 1.7],
      ["zoom"],
      6,
      0.4,
      12.5,
      1.8,
    ]);
    expect(map.getLayer("sw-names")!.minzoom).toBe(10.5);
    expect(map.getLayer("sw-readings")!.minzoom).toBe(9.5);
    expect(map.dragRotate.isEnabled()).toBe(false);
    expect(map.getMaxPitch()).toBe(0);
    expect(screen.getByText("Not for navigation.")).toBeTruthy();

    await waitFor(() => expect(bounds.length).toBeGreaterThan(0), { timeout: 10000 });
    const { north, south, east, west } = bounds[0];
    expect(north).toBeGreaterThan(south);
    expect(east).toBeGreaterThan(west);
  });

  test("draws live pins, holds them while the next hour loads, and dots below the reading zoom", async () => {
    const ref = createRef<MapRef>();
    const props = {
      ref,
      mapStyle: style,
      initialViewState: { ...SEATTLE, zoom: 10.5 },
      focusStation: "noaa/9447130",
    };
    const { rerender } = render(<StationsMap {...props} now={NOW} />, { wrapper: mapWrapper() });
    const map = await loadedMap(ref);
    const icons = () => sourcePins(map).map((f) => f.properties!);
    const seattle = () => icons().find((p) => p.key === "tide:noaa/9447130");

    await waitFor(
      () => {
        const pins = icons();
        expect(pins.some((p) => String(p.icon).startsWith("sw-pin|gauge|"))).toBe(true);
        expect(pins.some((p) => String(p.icon).startsWith("sw-pin|arrow|"))).toBe(true);
        expect(seattle()?.selected).toBe(true);
        expect(seattle()?.reading).toMatch(/^-?\d+\.\d$/);
        expect(screen.getByLabelText("Map legend").textContent).toContain("Tides ft");
        expect(screen.getByLabelText("Map legend").textContent).toContain("Currents kn");
        expect(seattle()?.icon).toMatch(/^sw-pin\|gauge\|/);
      },
      { timeout: 15000 },
    );

    // The next hour is a new window, not yet loaded.
    rerender(<StationsMap {...props} now={NOW + 3_600_000} />);
    expect(seattle()?.icon).toMatch(/^sw-pin\|gauge\|/);

    // Below the reading zoom every pin is a dot, still colored where its predictions are loaded.
    map.jumpTo({ zoom: 8 });
    await waitFor(
      () => {
        const pins = icons();
        expect(pins.every((p) => String(p.icon).startsWith("sw-pin|dot|"))).toBe(true);
        expect(seattle()?.icon).not.toBe("sw-pin|dot|rgb(88, 136, 168)");
      },
      { timeout: 10000 },
    );
  });

  test("current pins stay unknown until both timeline and events are loaded", async () => {
    const ref = createRef<MapRef>();
    const queryClient = createQueryClient();
    await queryClient.fetchQuery(
      currentTimelineQuery(
        inject("apiBaseUrl"),
        "noaa/PUG1701",
        cardRange(Math.floor(NOW / 3_600_000) * 3_600_000).timeline,
      ),
    );
    const events = holdRequests((u) => u.includes("/currents/stations/") && u.includes("/events?"));
    try {
      render(
        <StationsMap
          ref={ref}
          mapStyle={style}
          now={NOW}
          initialViewState={{ longitude: -122.644, latitude: 48.406, zoom: 11 }}
          focusStation="noaa/PUG1701"
        />,
        { wrapper: mapWrapper(queryClient) },
      );
      const map = await loadedMap(ref);
      const pin = () =>
        sourcePins(map).find((f) => f.properties!.key === "current:noaa/PUG1701")?.properties;
      await waitFor(() => expect(pin()).toBeDefined(), { timeout: 10000 });
      await waitFor(
        () =>
          expect(
            queryClient
              .getQueryCache()
              .getAll()
              .some(
                (q) =>
                  q.queryKey[1] === "current-timeline" &&
                  (q.queryKey[2] as { id?: string })?.id === "noaa/PUG1701" &&
                  q.state.status === "success",
              ),
          ).toBe(true),
        { timeout: 10000 },
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(pin()!.icon).toBe("sw-pin|dot|rgb(88, 136, 168)");
      expect(pin()!.reading).toBeUndefined();
      events.release();
      await waitFor(() => expect(pin()!.icon).toMatch(/^sw-pin\|arrow\|/), { timeout: 15000 });
    } finally {
      events.release();
      vi.restoreAllMocks();
    }
  });

  test("a rotating current retains a directional map pin at an axis crossing", async () => {
    const ref = createRef<MapRef>();
    render(
      <StationsMap
        ref={ref}
        mapStyle={style}
        now={Date.parse("2026-11-02T04:12:46.039Z")}
        initialViewState={{ longitude: -122.644, latitude: 48.406, zoom: 11 }}
        focusStation="noaa/PUG1701"
      />,
      { wrapper: mapWrapper() },
    );
    const map = await loadedMap(ref);
    await waitFor(
      () => {
        const pin = sourcePins(map).find((f) => f.properties!.key === "current:noaa/PUG1701");
        expect(pin?.properties!.icon).toMatch(/^sw-pin\|arrow\|/);
        expect(pin?.properties!.icon).not.toBe("sw-pin|arrow|rgb(136, 184, 104)");
        expect(pin?.properties!.reading).toBeDefined();
      },
      { timeout: 15000 },
    );
  });

  test("the legend follows height units without labeling cached feet as meters", async () => {
    const ref = createRef<MapRef>();
    function UnitsToggle() {
      const update = useUpdateConfig();
      return <button onClick={() => update({ units: "meters" })}>Use meters</button>;
    }
    render(
      <>
        <UnitsToggle />
        <StationsMap
          ref={ref}
          mapStyle={style}
          now={NOW}
          initialViewState={{ ...SEATTLE, zoom: 10.5 }}
        />
      </>,
      { wrapper: mapWrapper() },
    );
    const map = await loadedMap(ref);
    const seattle = () =>
      sourcePins(map).find((f) => f.properties!.key === "tide:noaa/9447130")?.properties;
    await waitFor(() => expect(seattle()?.reading).toMatch(/^-?\d+\.\d$/), { timeout: 15000 });
    const requests = holdRequests((u) => u.includes("units=meters"));
    try {
      fireEvent.click(screen.getByRole("button", { name: "Use meters" }));
      await waitFor(() =>
        expect(screen.getByLabelText("Map legend").textContent).toContain("Tides m"),
      );
      expect(seattle()?.reading).toBeUndefined();
    } finally {
      requests.release();
    }
    await waitFor(() => expect(seattle()?.reading).toMatch(/^-?\d+\.\d{2}$/), { timeout: 10000 });
  });

  test("an embedded map keeps units beside its readings", async () => {
    const ref = createRef<MapRef>();
    render(
      <StationsMap
        ref={ref}
        mapStyle={style}
        now={NOW}
        showLegend={false}
        initialViewState={{ ...SEATTLE, zoom: 10.5 }}
      />,
      { wrapper: mapWrapper() },
    );
    const map = await loadedMap(ref);
    await waitFor(
      () =>
        expect(
          sourcePins(map).find((f) => f.properties!.key === "tide:noaa/9447130")?.properties!
            .reading,
        ).toMatch(/^-?\d+\.\d ft$/),
      { timeout: 15000 },
    );
    expect(screen.queryByLabelText("Map legend")).toBeNull();
  });

  test("asks for predictions only for stations in view at the reading zoom", async () => {
    const ref = createRef<MapRef>();
    const fetches = vi.spyOn(window, "fetch");
    const predicted = () =>
      fetches.mock.calls
        .map(([url]) => String(url).match(/\/stations\/(.+)\/timeline\?/)?.[1])
        .filter((id): id is string => !!id);
    try {
      render(
        <StationsMap
          ref={ref}
          mapStyle={style}
          now={NOW}
          initialViewState={{ ...SEATTLE, zoom: 9 }}
        />,
        { wrapper: mapWrapper() },
      );
      const map = await loadedMap(ref);
      // Tides and currents list separately, and a late list changes which station holds each cell.
      const kinds = () =>
        new Set(sourcePins(map).map((f) => String(f.properties!.key).split(":")[0]));
      await waitFor(() => expect([...kinds()].sort()).toEqual(["current", "tide"]), {
        timeout: 10000,
      });
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(fetches.mock.calls.some(([url]) => String(url).includes("/stations?bbox="))).toBe(
        true,
      );
      expect(predicted()).toEqual([]);

      map.jumpTo({ zoom: 10.5 });
      await waitFor(() => expect(predicted().length).toBeGreaterThan(0), { timeout: 10000 });
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const bounds = map.getBounds();
      const pins = sourcePins(map);
      const at = (id: string) =>
        pins.find((f) => String(f.properties!.key).endsWith(`:${id}`))!.geometry.coordinates as [
          number,
          number,
        ];
      expect(pins.some((f) => !bounds.contains(f.geometry.coordinates as [number, number]))).toBe(
        true,
      );
      for (const id of predicted()) expect(bounds.contains(at(id))).toBe(true);
    } finally {
      fetches.mockRestore();
    }
  });

  test("lists the stations on both sides of the dateline across 180°", async () => {
    const ref = createRef<MapRef>();
    const fetches = vi.spyOn(window, "fetch");
    try {
      // Fiji's Lau and Koro seas: Moala Island at 179.97°E, Totoya Island at 179.81°W.
      render(
        <StationsMap
          ref={ref}
          mapStyle={style}
          now={NOW}
          initialViewState={{ longitude: 180, latitude: -18.6, zoom: 7 }}
        />,
        { wrapper: mapWrapper() },
      );
      const map = await loadedMap(ref);
      const pinned = () => sourcePins(map).map((f) => String(f.properties!.key));
      await waitFor(
        () => {
          expect(pinned()).toContain("tide:noaa/TPT2879");
          expect(pinned()).toContain("tide:noaa/TPT2877");
        },
        { timeout: 10000 },
      );
      const boxes = fetches.mock.calls
        .map(([url]) => new URL(String(url)).searchParams.get("bbox"))
        .filter((bbox): bbox is string => !!bbox)
        .map((bbox) => bbox.split(",").map(Number));
      expect(boxes.length).toBeGreaterThan(0);
      for (const [west, , east] of boxes) expect(west).toBeGreaterThan(east);
    } finally {
      fetches.mockRestore();
    }
  });

  test("keeps the station with the larger tide range in a shared cell", async () => {
    const ref = createRef<MapRef>();
    // Port Aransas, Texas: at zoom 8 two NOAA harmonic stations share a cell. Their ranges
    // (HAT - LAT, as NOAA publishes them) are 0.86 m at 8775237 and 1.44 m at 8775270.
    render(
      <StationsMap
        ref={ref}
        mapStyle={style}
        now={NOW}
        initialViewState={{ longitude: -97.06, latitude: 27.835, zoom: 8 }}
      />,
      { wrapper: mapWrapper() },
    );
    const map = await loadedMap(ref);
    const pinned = () => sourcePins(map).map((f) => String(f.properties!.key));
    await waitFor(() => expect(pinned()).toContain("tide:noaa/8775270"), { timeout: 10000 });
    expect(pinned()).not.toContain("tide:noaa/8775237");
    // Labels collide by the same rank: 8775270 places its name before 8775241 (1.07 m) next door.
    const rank = (key: string) =>
      sourcePins(map).find((f) => f.properties!.key === key)!.properties!.rank as number;
    expect(rank("tide:noaa/8775270")).toBeLessThan(rank("tide:noaa/8775241"));
  });

  describe("credits", () => {
    const bergen = { longitude: 5.320487, latitude: 60.398046 };

    async function renderBergen() {
      const ref = createRef<MapRef>();
      const { container } = render(
        <StationsMap
          ref={ref}
          mapStyle={style}
          now={NOW}
          initialViewState={{ ...bergen, zoom: 11 }}
          onStationSelect={() => {}}
        />,
        { wrapper: mapWrapper() },
      );
      return { container, map: await loadedMap(ref) };
    }

    test("late basemap attribution stays visible for five seconds before folding", async () => {
      const queryClient = createQueryClient();
      const fetch = vi.spyOn(window, "fetch").mockImplementation(async () => Response.json([]));
      try {
        const ref = createRef<MapRef>();
        const { container } = render(
          <StationsMap
            ref={ref}
            mapStyle={style}
            now={NOW}
            initialViewState={{ longitude: 0, latitude: 0, zoom: 6 }}
          />,
          { wrapper: mapWrapper(queryClient) },
        );
        const map = await loadedMap(ref);
        await waitFor(() => expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0));
        await waitFor(() => expect(queryClient.isFetching()).toBe(0));
        const added = performance.now();
        map.addSource("credited", {
          type: "geojson",
          attribution: "Test basemap credit",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({ id: "credited", type: "circle", source: "credited" });
        const control = container.querySelector(".maplibregl-ctrl-attrib")!;
        await waitFor(() => expect(control.textContent).toContain("Test basemap credit"));
        expect(control.classList.contains("maplibregl-compact-show")).toBe(true);
        await waitFor(
          () => expect(control.classList.contains("maplibregl-compact-show")).toBe(false),
          { timeout: 7000 },
        );
        expect(performance.now() - added).toBeGreaterThanOrEqual(5000);
        fireEvent.click(container.querySelector(".maplibregl-ctrl-attrib-button")!);
        expect(control.classList.contains("maplibregl-compact-show")).toBe(true);
        map.fire("styledata");
        expect(control.classList.contains("maplibregl-compact-show")).toBe(true);
      } finally {
        fetch.mockRestore();
      }
    });

    test("reading attribution cancels its pending fold", async () => {
      const queryClient = createQueryClient();
      const fetch = vi.spyOn(window, "fetch").mockImplementation(async () => Response.json([]));
      try {
        const ref = createRef<MapRef>();
        const { container } = render(
          <StationsMap
            ref={ref}
            mapStyle={style}
            now={NOW}
            initialViewState={{ longitude: 0, latitude: 0, zoom: 6 }}
          />,
          { wrapper: mapWrapper(queryClient) },
        );
        const map = await loadedMap(ref);
        await waitFor(() => expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0));
        await waitFor(() => expect(queryClient.isFetching()).toBe(0));
        const added = performance.now();
        map.addSource("credited", {
          type: "geojson",
          attribution: "Test basemap credit",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({ id: "credited", type: "circle", source: "credited" });
        const control = container.querySelector(".maplibregl-ctrl-attrib")!;
        await waitFor(() => expect(control.textContent).toContain("Test basemap credit"));
        expect(control.classList.contains("maplibregl-compact-show")).toBe(true);
        fireEvent.focusIn(control);
        await waitFor(() => expect(performance.now() - added).toBeGreaterThan(5100), {
          timeout: 7000,
        });
        expect(control.classList.contains("maplibregl-compact-show")).toBe(true);
      } finally {
        fetch.mockRestore();
      }
    });

    test("the stations predicted in view, beside the basemap's", async () => {
      const { container, map } = await renderBergen();
      const controls = () => [...container.querySelectorAll(".maplibregl-ctrl-attrib")];
      // MapLibre hides an emptied control without clearing its text.
      const control = () => {
        const [only] = controls();
        return only?.classList.contains("maplibregl-attrib-empty") ? "" : only?.textContent;
      };
      const folded = () => controls().map((c) => !c.classList.contains("maplibregl-compact-show"));

      await waitFor(
        () => expect(control()).toMatch(/Source: .*Kartverket .+ Licensed CC BY 4\.0/),
        {
          timeout: 10000,
        },
      );

      expect(folded()).toEqual([false]);

      // A drag folds the control to its ⓘ, and a change of credits leaves it folded.
      map.fire("drag");
      expect(folded()).toEqual([true]);

      // Just off screen, Bergen's pin keeps its predictions in the margin but shows none of them.
      map.jumpTo({ center: map.unproject([500, 150]) });
      await waitFor(() => expect(control()).toBe(""));
      map.jumpTo({ center: [bergen.longitude, bergen.latitude] });
      await waitFor(() => expect(control()).toMatch(/Source: .*Kartverket/));
      expect(folded()).toEqual([true]);

      // Off Seattle only NOAA's stations are predicted, whose credit is the database's alone.
      map.jumpTo({ center: [SEATTLE.longitude, SEATTLE.latitude] });
      await waitFor(
        () =>
          expect(control()).toBe(
            "Slackwater database (https://github.com/openwatersio/slackwater-database)",
          ),
        { timeout: 10000 },
      );
      fireEvent.click(container.querySelector(".maplibregl-ctrl-attrib-button")!);
      expect(folded()).toEqual([false]);
      map.jumpTo({ center: [bergen.longitude, bergen.latitude] });
      await waitFor(() => expect(control()).toMatch(/Source: .*Kartverket/));
      expect(folded()).toEqual([false]);
    });

    test("the open card credits its station in the map control, without a caption", async () => {
      const { container, map } = await renderBergen();
      await waitFor(
        () =>
          expect(
            map
              .queryRenderedFeatures({ layers: ["sw-pins"] })
              .some((f) => f.properties.key === "tide:kartverket/BGO"),
          ).toBe(true),
        { timeout: 10000 },
      );

      const canvas = container.querySelector("canvas")!;
      const pin = map.project([bergen.longitude, bergen.latitude]);
      tap(canvas, pin.x - 20, pin.y);
      await screen.findByRole("button", { name: /Bergen/ }, { timeout: 10000 });
      const control = container.querySelector(".maplibregl-ctrl-attrib")!;
      const captions = () =>
        screen.queryAllByText(/^Slackwater database/).filter((p) => !p.closest(".maplibregl-ctrl"));
      expect(captions()).toEqual([]);

      // The selected card still shows predictions after its pin leaves the view.
      map.jumpTo({ center: map.unproject([500, 150]) });
      await waitFor(() =>
        expect(
          map
            .queryRenderedFeatures({ layers: ["sw-pins"] })
            .some((f) => f.properties.key === "tide:kartverket/BGO"),
        ).toBe(false),
      );
      await waitFor(() => expect(control.textContent).toMatch(/Source: .*Kartverket/));
      expect(control.classList.contains("maplibregl-attrib-empty")).toBe(false);
      tap(canvas, 5, 5);
      await waitFor(() => expect(screen.queryByRole("button", { name: /Bergen/ })).toBeNull());
      await waitFor(() => expect(control.classList.contains("maplibregl-attrib-empty")).toBe(true));
    });
  });

  test("an embedded map can open a pin directly without covering itself with a card", async () => {
    const ref = createRef<MapRef>();
    const onPinSelect = vi.fn();
    const { container } = render(
      <StationsMap
        ref={ref}
        mapStyle={style}
        now={NOW}
        initialViewState={{ ...SEATTLE, zoom: 12 }}
        onPinSelect={onPinSelect}
      />,
      { wrapper: mapWrapper() },
    );
    const map = await loadedMap(ref);
    await waitFor(
      () =>
        expect(
          map
            .queryRenderedFeatures({ layers: ["sw-pins"] })
            .some((f) => f.properties.key === "tide:noaa/9447130"),
        ).toBe(true),
      { timeout: 15000 },
    );
    const point = map.project([SEATTLE.longitude, SEATTLE.latitude]);
    tap(container.querySelector("canvas")!, point.x, point.y);
    expect(onPinSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "noaa/9447130", kind: "tide" }),
    );
    expect(screen.queryByRole("button", { name: /Seattle/ })).toBeNull();
  });

  test("a tap shows the station's card, the card opens it, and water deselects", async () => {
    const ref = createRef<MapRef>();
    const onStationSelect = vi.fn();
    const { container } = render(
      <StationsMap
        ref={ref}
        mapStyle={style}
        now={NOW}
        initialViewState={{ ...SEATTLE, zoom: 12 }}
        onStationSelect={onStationSelect}
      />,
      { wrapper: mapWrapper() },
    );
    const map = await loadedMap(ref);
    await waitFor(
      () =>
        expect(
          map
            .queryRenderedFeatures({ layers: ["sw-pins"] })
            .some((f) => f.properties.key === "tide:noaa/9447130"),
        ).toBe(true),
      { timeout: 15000 },
    );

    const canvas = container.querySelector("canvas")!;
    const pin = map.project([SEATTLE.longitude, SEATTLE.latitude]);
    // Clear of the glyph, which is about 13 px wide here, but inside its 44 px target.
    tap(canvas, pin.x - 20, pin.y);
    const card = await screen.findByRole("button", { name: /Seattle/ }, { timeout: 10000 });
    expect(screen.queryByRole("button", { name: "My Location" })).toBeNull();
    // The legend stays below the card, inside the map.
    const note = screen.getByText("Not for navigation.").getBoundingClientRect();
    expect(note.top).toBeGreaterThanOrEqual(card.getBoundingClientRect().bottom);
    expect(note.top).toBeGreaterThanOrEqual(canvas.getBoundingClientRect().top);
    await waitFor(
      () =>
        expect(
          sourcePins(map).find((f) => f.properties!.key === "tide:noaa/9447130")?.properties!
            .selected,
        ).toBe(true),
      { timeout: 10000 },
    );

    fireEvent.click(card);
    expect(onStationSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "noaa/9447130", kind: "tide" }),
    );

    // The panel's pan has to finish before a canvas point means a place.
    await waitFor(() => expect(map.isMoving()).toBe(false), { timeout: 5000 });
    tap(canvas, 5, 5);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Seattle/ })).toBeNull());

    // A tap while the pins are out of the style, as before they load, is ignored;
    // react-map-gl would catch a throwing handler and log it.
    map.removeLayer("sw-pins");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      tap(canvas, 10, 10);
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });
});
