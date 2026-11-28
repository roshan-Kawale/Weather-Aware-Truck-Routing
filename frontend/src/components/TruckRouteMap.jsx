import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { Flame, Pause, Play } from "lucide-react";
import { RISK_COLORS, RISK_LEGEND_ITEMS } from "../constants/riskStyles";

const CARTO_POSITRON_STYLE =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

const EMPTY_FEATURE_COLLECTION = {
  type: "FeatureCollection",
  features: [],
};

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

function buildHeatmapGeoJson(heatmapCorridor, hourOffset) {
  if (!heatmapCorridor || !heatmapCorridor.points) {
    return EMPTY_FEATURE_COLLECTION;
  }

  return {
    type: "FeatureCollection",
    features: heatmapCorridor.points.map((pt) => ({
      type: "Feature",
      properties: {
        intensity: pt.intensities[hourOffset] ?? 0,
      },
      geometry: {
        type: "Point",
        coordinates: [pt.lon, pt.lat],
      },
    })),
  };
}

function createCheckpointPopupNode(props) {
  const container = document.createElement("div");
  container.className = "space-y-1.5 text-xs text-slate-800 min-w-[200px]";

  const header = document.createElement("div");
  header.className = "flex items-center justify-between gap-2";

  const title = document.createElement("span");
  title.className = "font-bold text-slate-900";
  title.textContent = `Mile ${props.mile}`;

  const badge = document.createElement("span");
  badge.className = "rounded-full px-2 py-0.5 text-[11px] font-semibold text-white";
  badge.style.backgroundColor = RISK_COLORS[props.risk_level] || "#475569";
  badge.textContent = props.risk_level;

  header.appendChild(title);
  header.appendChild(badge);
  container.appendChild(header);

  const etaRow = document.createElement("p");
  etaRow.className = "text-slate-600";
  etaRow.textContent = `ETA: ${new Date(props.eta).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })}`;
  container.appendChild(etaRow);

  const metrics = document.createElement("p");
  metrics.className = "font-medium text-slate-700";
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

export default function TruckRouteMap({ analysis, activeRouteId }) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const popupRef = useRef(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [forecastHour, setForecastHour] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(true);

  const activeRoute = useMemo(() => {
    if (!analysis?.routes) return null;
    return (
      analysis.routes.find((r) => r.id === activeRouteId) || analysis.routes[0] || null
    );
  }, [analysis, activeRouteId]);

  // Reset slider to departure hour (0h) when a new route analysis loads.
  useEffect(() => {
    setForecastHour(0);
    setIsPlaying(false);
  }, [analysis]);

  // Advance forecast slider smoothly when Play is active.
  useEffect(() => {
    if (!isPlaying || !analysis?.heatmap_corridor) return;
    const timer = setInterval(() => {
      setForecastHour((prev) => (prev >= 48 ? 0 : prev + 1));
    }, 450);
    return () => clearInterval(timer);
  }, [isPlaying, analysis]);

  // Initialize MapLibre once on mount and configure WebGL heatmap, routes, and checkpoints.
  useEffect(() => {
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: CARTO_POSITRON_STYLE,
      center: [-98.5795, 39.8283],
      zoom: 4,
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

      // Layer 1 (Bottom): Smooth blurred WebGL weather intensity heatmap.
      map.addLayer({
        id: "corridor-heatmap-layer",
        type: "heatmap",
        source: "heatmap-source",
        paint: {
          "heatmap-weight": ["interpolate", ["linear"], ["get", "intensity"], 0, 0, 1, 1],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 3, 0.9, 8, 1.6],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 3, 28, 6, 48, 9, 75],
          "heatmap-opacity": 0.72,
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(34, 197, 94, 0)",
            0.15,
            "rgba(34, 197, 94, 0.45)",
            0.4,
            "rgba(234, 179, 8, 0.65)",
            0.7,
            "rgba(249, 115, 22, 0.8)",
            1,
            "rgba(220, 38, 38, 0.9)",
          ],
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

      map.on("mouseenter", "checkpoints-circle-layer", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "checkpoints-circle-layer", () => {
        map.getCanvas().style.cursor = "";
      });

      map.on("click", "checkpoints-circle-layer", (event) => {
        const feature = event.features?.[0];
        if (!feature) return;

        if (popupRef.current) {
          popupRef.current.remove();
        }
        popupRef.current = new maplibregl.Popup({ offset: 12 })
          .setLngLat(feature.geometry.coordinates)
          .setDOMContent(createCheckpointPopupNode(feature.properties))
          .addTo(map);
      });

      setIsMapReady(true);
    });

    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(mapContainerRef.current);

    return () => {
      resizeObserver.disconnect();
      if (popupRef.current) {
        popupRef.current.remove();
      }
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update routes, active route checkpoints, and camera bounds when selection changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapReady || !map) return;

    if (popupRef.current) {
      popupRef.current.remove();
      popupRef.current = null;
    }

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

  // Update only the WebGL heatmap GeoJSON source when scrubbing 0-48h slider.
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapReady || !map) return;

    const heatmapSource = map.getSource("heatmap-source");
    heatmapSource?.setData(
      buildHeatmapGeoJson(analysis?.heatmap_corridor, forecastHour)
    );
  }, [isMapReady, analysis, forecastHour]);

  // Toggle heatmap layer visibility cleanly without removing source data.
  useEffect(() => {
    const map = mapRef.current;
    if (!isMapReady || !map || !map.getLayer("corridor-heatmap-layer")) return;
    map.setLayoutProperty(
      "corridor-heatmap-layer",
      "visibility",
      showHeatmap ? "visible" : "none"
    );
  }, [isMapReady, showHeatmap]);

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

  return (
    <div className="relative h-full w-full">
      <div ref={mapContainerRef} className="h-full w-full" />

      {/* Risk Level Legend */}
      <div className="absolute top-3 right-3 z-10 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-md backdrop-blur-sm">
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
          Weather Risk
        </p>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {RISK_LEGEND_ITEMS.map((item) => (
            <div key={item.label} className="flex items-center gap-1.5 text-xs text-slate-700">
              <span
                className="h-2.5 w-2.5 rounded-full border border-white shadow-xs"
                style={{ backgroundColor: item.color }}
              />
              <span>{item.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 0-48 Hour Corridor Weather Heatmap Slider */}
      {analysis?.heatmap_corridor && (
        <div className="absolute right-3 bottom-4 left-3 z-10 mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-lg backdrop-blur-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPlaying((prev) => !prev)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                aria-label={isPlaying ? "Pause forecast" : "Play forecast"}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Corridor Weather Heatmap (+{forecastHour}h)
                </p>
                <p className="text-[11px] text-slate-500">{sliderTimestampLabel}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowHeatmap((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                showHeatmap
                  ? "border-orange-200 bg-orange-50 text-orange-700"
                  : "border-slate-200 bg-slate-100 text-slate-600"
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              {showHeatmap ? "Heatmap On" : "Heatmap Off"}
            </button>
          </div>

          <div className="mt-2.5 flex items-center gap-3">
            <span className="text-[11px] font-semibold text-slate-500">0h</span>
            <input
              type="range"
              min="0"
              max="48"
              step="1"
              value={forecastHour}
              onChange={(e) => {
                setIsPlaying(false);
                setForecastHour(Number(e.target.value));
              }}
              className="h-2 w-full cursor-pointer accent-blue-600"
            />
            <span className="text-[11px] font-semibold text-slate-500">48h</span>
          </div>
        </div>
      )}
    </div>
  );
}
