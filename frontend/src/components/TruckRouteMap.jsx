import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { Flame } from "lucide-react";
import { RISK_COLORS, RISK_LEGEND_ITEMS } from "../constants/riskStyles";

const OPENFREEMAP_LIBERTY_STYLE =
  "https://tiles.openfreemap.org/styles/liberty";

const EMPTY_FEATURE_COLLECTION = {
  type: "FeatureCollection",
  features: [],
};

const SCRUBBER_TICKS = [0, 6, 12, 24, 36, 48];

function buildRoutesGeoJson(routes, activeRouteId) {
  if (!routes || routes.length === 0) {
    return EMPTY_FEATURE_COLLECTION;
  }

  // Put inactive routes first so the active route always draws on top.
  const ordered = [...routes].sort((a, b) =>
    a.id === activeRouteId ? 1 : b.id === activeRouteId ? -1 : 0
  );

  return {
    type: "FeatureCollection",
    features: ordered.map((route) => ({
      type: "Feature",
      properties: {
        id: route.id,
        isActive: route.id === activeRouteId,
        isRecommended: Boolean(route.is_recommended),
      },
      geometry: route.geometry,
    })),
  };
}

function buildCheckpointsGeoJson(route) {
  if (!route || !route.checkpoints) {
    return EMPTY_FEATURE_COLLECTION;
  }

  return {
    type: "FeatureCollection",
    features: route.checkpoints.map((cp) => ({
      type: "Feature",
      properties: {
        index: cp.index,
        mile: cp.mile,
        eta: cp.eta,
        wind_mph: cp.wind_mph,
        rain_in: cp.rain_in,
        snow_in: cp.snow_in,
        risk_level: cp.risk_level,
        risk_reason: cp.risk_reason,
      },
      geometry: {
        type: "Point",
        coordinates: [cp.lon, cp.lat],
      },
    })),
  };
}

function buildHeatmapGeoJson(heatmapCorridor, activeRouteId, hourOffset) {
  if (!heatmapCorridor || !heatmapCorridor.points || !activeRouteId) {
    return EMPTY_FEATURE_COLLECTION;
  }

  const halfLat = (heatmapCorridor.cell_lat_deg || 0.5) / 2;
  const halfLon = (heatmapCorridor.cell_lon_deg || 0.5) / 2;

  const selectedCells = heatmapCorridor.points.filter(
    (pt) => !pt.route_ids || pt.route_ids.includes(activeRouteId)
  );

  return {
    type: "FeatureCollection",
    features: selectedCells.map((pt) => {
      const minLon = pt.lon - halfLon;
      const maxLon = pt.lon + halfLon;
      const minLat = pt.lat - halfLat;
      const maxLat = pt.lat + halfLat;

      return {
        type: "Feature",
        properties: {
          intensity: pt.intensities[hourOffset] ?? 0,
        },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [minLon, minLat],
              [maxLon, minLat],
              [maxLon, maxLat],
              [minLon, maxLat],
              [minLon, minLat],
            ],
          ],
        },
      };
    }),
  };
}

function createCheckpointPopupNode(props) {
  const container = document.createElement("div");
  container.className = "space-y-1.5 text-xs text-slate-800 min-w-[205px]";

  const header = document.createElement("div");
  header.className = "flex items-center justify-between gap-2";

  const title = document.createElement("span");
  title.className = "tabular-nums font-bold text-slate-900";
  title.textContent = `Mile ${Math.round(Number(props.mile))}`;

  const badge = document.createElement("span");
  badge.className = "rounded-full px-2 py-0.5 text-[11px] font-semibold text-white";
  badge.style.backgroundColor = RISK_COLORS[props.risk_level] || "#475569";
  badge.textContent = props.risk_level;

  header.appendChild(title);
  header.appendChild(badge);
  container.appendChild(header);

  const etaRow = document.createElement("p");
  etaRow.className = "tabular-nums text-slate-600";
  etaRow.textContent = `ETA: ${new Date(props.eta).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })}`;
  container.appendChild(etaRow);

  const metrics = document.createElement("p");
  metrics.className = "tabular-nums font-medium text-slate-700";
  metrics.textContent = `Wind ${props.wind_mph} mph · Rain ${props.rain_in} in/hr · Snow ${props.snow_in} in/hr`;
  container.appendChild(metrics);

  if (props.risk_reason) {
    const reason = document.createElement("p");
    reason.className = "border-t border-slate-100 pt-1 text-[11px] text-slate-600";
    reason.textContent = props.risk_reason;
    container.appendChild(reason);
  }

  return container;
}

function createEndpointMarkerElement(kind) {
  const isOrigin = kind === "origin";
  const el = document.createElement("div");
  el.style.width = "32px";
  el.style.height = "32px";
  el.style.borderRadius = "9999px";
  el.style.display = "flex";
  el.style.alignItems = "center";
  el.style.justifyContent = "center";
  el.style.backgroundColor = isOrigin ? "#2563EB" : "#DC2626";
  el.style.border = "2.5px solid #ffffff";
  el.style.boxShadow = "0 4px 12px rgba(15, 23, 42, 0.28)";
  el.style.cursor = "pointer";

  // Static Lucide-matching SVG icon for Origin (Truck) or Destination (Flag).
  el.innerHTML = isOrigin
    ? '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>'
    : '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>';

  return el;
}

function createEndpointPopupNode(kind, location, subtitle) {
  const isOrigin = kind === "origin";
  const box = document.createElement("div");
  box.className = "space-y-1 text-xs text-slate-800 max-w-[240px]";

  const badge = document.createElement("span");
  badge.className = `inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white ${
    isOrigin ? "bg-[#2563EB]" : "bg-[#DC2626]"
  }`;
  badge.textContent = isOrigin ? "Origin" : "Destination";
  box.appendChild(badge);

  const labelEl = document.createElement("p");
  labelEl.className = "font-semibold text-slate-900 leading-snug";
  labelEl.textContent = location.label;
  box.appendChild(labelEl);

  if (subtitle) {
    const subEl = document.createElement("p");
    subEl.className = "tabular-nums text-[11px] text-slate-500";
    subEl.textContent = subtitle;
    box.appendChild(subEl);
  }

  return box;
}

export default function TruckRouteMap({
  analysis,
  activeRouteId,
  selectedOrigin,
  selectedDestination,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const popupRef = useRef(null);
  const originMarkerRef = useRef(null);
  const destMarkerRef = useRef(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [forecastHour, setForecastHour] = useState(0);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [visibleRisks, setVisibleRisks] = useState(() =>
    RISK_LEGEND_ITEMS.map((item) => item.label)
  );

  const activeRoute = useMemo(() => {
    if (!analysis?.routes) return null;
    return (
      analysis.routes.find((r) => r.id === activeRouteId) || analysis.routes[0] || null
    );
  }, [analysis, activeRouteId]);

  // Reset slider to departure hour (0h) when a new route analysis loads.
  useEffect(() => {
    setForecastHour(0);
  }, [analysis]);

  // Initialize MapLibre once on mount and configure grid tiles, routes, and hover checkpoints.
  useEffect(() => {
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: OPENFREEMAP_LIBERTY_STYLE,
      center: [-96.5, 38.5],
      zoom: 4,
      minZoom: 4,
    });

    map.addControl(new maplibregl.NavigationControl(), "top-left");
    mapRef.current = map;

    map.on("load", () => {
      map.addSource("heatmap-source", {
        type: "geojson",
        data: EMPTY_FEATURE_COLLECTION,
      });

      map.addSource("routes-source", {
        type: "geojson",
        data: EMPTY_FEATURE_COLLECTION,
      });

      map.addSource("checkpoints-source", {
        type: "geojson",
        data: EMPTY_FEATURE_COLLECTION,
      });

      // Layer 1 (Bottom): Colored corridor grid tiles for the selected route (Green -> Red).
      map.addLayer({
        id: "corridor-grid-fill",
        type: "fill",
        source: "heatmap-source",
        paint: {
          "fill-color": [
            "interpolate",
            ["linear"],
            ["get", "intensity"],
            0.0,
            "#16a34a",
            0.25,
            "#84cc16",
            0.45,
            "#facc15",
            0.7,
            "#f97316",
            0.9,
            "#dc2626",
          ],
          "fill-opacity": [
            "interpolate",
            ["linear"],
            ["get", "intensity"],
            0.0,
            0.34,
            0.45,
            0.48,
            0.9,
            0.68,
          ],
        },
      });

      map.addLayer({
        id: "corridor-grid-outline",
        type: "line",
        source: "heatmap-source",
        paint: {
          "line-color": "#0f172a",
          "line-opacity": 0.18,
          "line-width": 1,
        },
      });

      // Layer 2: Alternative (inactive) dashed routes.
      map.addLayer({
        id: "routes-inactive-layer",
        type: "line",
        source: "routes-source",
        filter: ["==", ["get", "isActive"], false],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#64748b",
          "line-width": 3,
          "line-opacity": 0.65,
          "line-dasharray": [2, 2],
        },
      });

      // Layer 3: Active/selected route halo and solid highlight line.
      map.addLayer({
        id: "routes-active-casing",
        type: "line",
        source: "routes-source",
        filter: ["==", ["get", "isActive"], true],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": 8,
          "line-opacity": 0.9,
        },
      });

      map.addLayer({
        id: "routes-active-layer",
        type: "line",
        source: "routes-source",
        filter: ["==", ["get", "isActive"], true],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#2563eb",
          "line-width": 5,
        },
      });

      // Layer 4 (Top): Risk-colored checkpoints for the active route.
      map.addLayer({
        id: "checkpoints-circle-layer",
        type: "circle",
        source: "checkpoints-source",
        paint: {
          "circle-radius": [
            "match",
            ["get", "risk_level"],
            "No Travel",
            8,
            "Severe",
            7,
            6,
          ],
          "circle-color": [
            "match",
            ["get", "risk_level"],
            "Low",
            RISK_COLORS.Low,
            "Moderate",
            RISK_COLORS.Moderate,
            "High",
            RISK_COLORS.High,
            "Severe",
            RISK_COLORS.Severe,
            "No Travel",
            RISK_COLORS["No Travel"],
            "#475569",
          ],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      // Show checkpoint card strictly on hover rather than click.
      const hoverPopup = new maplibregl.Popup({
        offset: 12,
        closeButton: false,
        closeOnClick: false,
      });
      popupRef.current = hoverPopup;

      map.on("mouseenter", "checkpoints-circle-layer", (event) => {
        map.getCanvas().style.cursor = "pointer";
        const feature = event.features?.[0];
        if (!feature) return;
        hoverPopup
          .setLngLat(feature.geometry.coordinates)
          .setDOMContent(createCheckpointPopupNode(feature.properties))
          .addTo(map);
      });

      map.on("mousemove", "checkpoints-circle-layer", (event) => {
        const feature = event.features?.[0];
        if (!feature) return;
        hoverPopup
          .setLngLat(feature.geometry.coordinates)
          .setDOMContent(createCheckpointPopupNode(feature.properties))
          .addTo(map);
      });

      map.on("mouseleave", "checkpoints-circle-layer", () => {
        map.getCanvas().style.cursor = "";
        hoverPopup.remove();
      });

      setIsMapReady(true);
    });

    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(mapContainerRef.current);

    return () => {
      resizeObserver.disconnect();
      originMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      if (popupRef.current) {
        popupRef.current.remove();
      }
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Render Origin (blue Truck) & Destination (red Flag) pins immediately when picked or routed.
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapReady || !map) return;

    originMarkerRef.current?.remove();
    originMarkerRef.current = null;
    destMarkerRef.current?.remove();
    destMarkerRef.current = null;

    const originPoint = selectedOrigin || analysis?.origin;
    const destPoint = selectedDestination || analysis?.destination;

    const endpointPopup = new maplibregl.Popup({
      offset: 18,
      closeButton: false,
      closeOnClick: false,
    });

    if (originPoint) {
      const el = createEndpointMarkerElement("origin");
      const departText = analysis?.departure_time
        ? `Depart: ${new Date(analysis.departure_time).toLocaleString([], {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}`
        : "";
      el.addEventListener("mouseenter", () => {
        endpointPopup
          .setLngLat([originPoint.lon, originPoint.lat])
          .setDOMContent(createEndpointPopupNode("origin", originPoint, departText))
          .addTo(map);
      });
      el.addEventListener("mouseleave", () => endpointPopup.remove());

      originMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([originPoint.lon, originPoint.lat])
        .addTo(map);
    }

    if (destPoint) {
      const el = createEndpointMarkerElement("destination");
      const lastCheckpoint = activeRoute?.checkpoints?.[activeRoute.checkpoints.length - 1];
      const arrivalText = lastCheckpoint?.eta
        ? `ETA: ${new Date(lastCheckpoint.eta).toLocaleString([], {
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}`
        : "";
      el.addEventListener("mouseenter", () => {
        endpointPopup
          .setLngLat([destPoint.lon, destPoint.lat])
          .setDOMContent(createEndpointPopupNode("destination", destPoint, arrivalText))
          .addTo(map);
      });
      el.addEventListener("mouseleave", () => endpointPopup.remove());

      destMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([destPoint.lon, destPoint.lat])
        .addTo(map);
    }

    // Preview selected pins smoothly before route analysis runs.
    if (!analysis) {
      if (originPoint && destPoint) {
        const bounds = new maplibregl.LngLatBounds()
          .extend([originPoint.lon, originPoint.lat])
          .extend([destPoint.lon, destPoint.lat]);
        map.fitBounds(bounds, { padding: 90, maxZoom: 9, duration: 600 });
      } else if (originPoint || destPoint) {
        const target = originPoint || destPoint;
        map.flyTo({
          center: [target.lon, target.lat],
          zoom: Math.max(map.getZoom(), 6),
          duration: 600,
        });
      }
    }

    return () => {
      endpointPopup.remove();
    };
  }, [isMapReady, selectedOrigin, selectedDestination, analysis, activeRoute]);

  // Update routes, active route checkpoints, and camera bounds when selection changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapReady || !map) return;

    popupRef.current?.remove();

    const routesSource = map.getSource("routes-source");
    const checkpointsSource = map.getSource("checkpoints-source");

    if (!analysis || !activeRoute) {
      routesSource?.setData(EMPTY_FEATURE_COLLECTION);
      checkpointsSource?.setData(EMPTY_FEATURE_COLLECTION);
      return;
    }

    routesSource?.setData(buildRoutesGeoJson(analysis.routes, activeRoute.id));
    checkpointsSource?.setData(buildCheckpointsGeoJson(activeRoute));

    const bounds = new maplibregl.LngLatBounds();
    for (const coord of activeRoute.geometry.coordinates) {
      bounds.extend(coord);
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: 70, duration: 700 });
    }
  }, [isMapReady, analysis, activeRoute]);

  // Filter visible checkpoint markers interactively from the top-right legend pills.
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapReady || !map || !map.getLayer("checkpoints-circle-layer")) return;
    map.setFilter("checkpoints-circle-layer", [
      "in",
      ["get", "risk_level"],
      ["literal", visibleRisks],
    ]);
  }, [isMapReady, visibleRisks]);

  // Update corridor grid polygons when selected route or 0-48h slider changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapReady || !map) return;

    const heatmapSource = map.getSource("heatmap-source");
    heatmapSource?.setData(
      buildHeatmapGeoJson(analysis?.heatmap_corridor, activeRoute?.id, forecastHour)
    );
  }, [isMapReady, analysis, activeRoute, forecastHour]);

  // Toggle grid heatmap layers visibility cleanly without removing source data.
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapReady || !map) return;
    const visibility = showHeatmap ? "visible" : "none";
    if (map.getLayer("corridor-grid-fill")) {
      map.setLayoutProperty("corridor-grid-fill", "visibility", visibility);
    }
    if (map.getLayer("corridor-grid-outline")) {
      map.setLayoutProperty("corridor-grid-outline", "visibility", visibility);
    }
  }, [isMapReady, showHeatmap]);

  function handleToggleRiskFilter(riskLabel) {
    setVisibleRisks((prev) =>
      prev.includes(riskLabel)
        ? prev.filter((item) => item !== riskLabel)
        : [...prev, riskLabel]
    );
  }

  const sliderTimestampLabel = useMemo(() => {
    if (!analysis?.departure_time) return "";
    const baseMs = new Date(analysis.departure_time).getTime();
    const targetDate = new Date(baseMs + forecastHour * 60 * 60 * 1000);
    return targetDate.toLocaleString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }, [analysis, forecastHour]);

  const thumbPercent = (forecastHour / 48) * 100;

  return (
    <div className="relative h-full w-full">
      <div ref={mapContainerRef} className="h-full w-full" />

      {/* Top-Right Interactive Glassmorphic Risk Legend */}
      <div className="absolute top-2.5 right-2.5 left-13 z-10 rounded-2xl border border-black/8 bg-white/92 px-3 py-2 shadow-[0_8px_24px_rgba(15,23,42,0.08)] backdrop-blur-md sm:top-3 sm:right-3 sm:left-auto sm:px-3.5 sm:py-2.5">
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          Checkpoint Risk Filter
        </p>
        <div className="flex flex-wrap gap-1 sm:gap-1.5">
          {RISK_LEGEND_ITEMS.map((item) => {
            const isEnabled = visibleRisks.includes(item.label);
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => handleToggleRiskFilter(item.label)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition sm:gap-1.5 sm:px-2.5 sm:py-1 sm:text-[11px] ${
                  isEnabled
                    ? "border-slate-200 bg-white text-slate-800 shadow-2xs hover:bg-slate-50"
                    : "border-slate-200/70 bg-slate-100/80 text-slate-400 line-through opacity-60"
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-white shadow-2xs"
                  style={{ backgroundColor: item.color }}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Unified Glassmorphic 0-48 Hour Timeline Scrubber */}
      {analysis?.heatmap_corridor && (
        <div className="absolute right-3 bottom-4 left-3 z-10 mx-auto max-w-3xl rounded-2xl border border-black/8 bg-white/92 px-4 pt-3.5 pb-3 shadow-[0_8px_24px_rgba(15,23,42,0.08)] backdrop-blur-md">
          <div className="flex items-center gap-3.5">
            {/* Scrubber Track + Floating Tooltip + Ticks */}
            <div className="min-w-0 flex-1">
              <div className="relative pt-5">
                {/* Floating Timestamp Tooltip above the Thumb */}
                <div
                  className="tabular-nums pointer-events-none absolute top-0 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm"
                  style={{
                    left: `clamp(72px, ${thumbPercent}%, calc(100% - 72px))`,
                  }}
                >
                  +{forecastHour}h • {sliderTimestampLabel}
                </div>

                <input
                  type="range"
                  min="0"
                  max="48"
                  step="1"
                  value={forecastHour}
                  onChange={(e) => setForecastHour(Number(e.target.value))}
                  aria-label="Forecast hour offset"
                  className="scrubber-range w-full"
                />
              </div>

              {/* Tick Marks */}
              <div className="tabular-nums mt-0.5 flex items-center justify-between text-[10px] font-medium text-slate-500">
                {SCRUBBER_TICKS.map((tick) => (
                  <span key={tick}>{tick === 0 ? "0h" : `+${tick}h`}</span>
                ))}
              </div>
            </div>

            {/* Vertical Divider + Heatmap On/Off Toggle */}
            <div className="h-9 w-px shrink-0 bg-slate-200" />

            <button
              type="button"
              onClick={() => setShowHeatmap((prev) => !prev)}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                showHeatmap
                  ? "border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100/70"
                  : "border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              {showHeatmap ? "Heatmap On" : "Heatmap Off"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
