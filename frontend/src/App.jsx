import { useEffect, useState } from "react";
import { Map as MapIcon, Route as RouteIcon, Sliders, Truck } from "lucide-react";
import { analyzeTruckRoutes, wakeUpBackend } from "./api/routingApi";
import RouteSummaryList from "./components/RouteSummaryList";
import TripForm from "./components/TripForm";
import TruckRouteMap from "./components/TruckRouteMap";

export default function App() {
  const [origin, setOrigin] = useState(null);
  const [destination, setDestination] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [activeRouteId, setActiveRouteId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [apiError, setApiError] = useState("");
  const [isEditingTrip, setIsEditingTrip] = useState(true);
  const [mobileTab, setMobileTab] = useState("form");

  useEffect(() => {
    wakeUpBackend();
  }, []);

  async function handleAnalyzeRoutes(payload) {
    setIsLoading(true);
    setApiError("");
    setIsEditingTrip(false);
    setMobileTab("results");

    try {
      const result = await analyzeTruckRoutes(payload);
      setAnalysis(result);
      setActiveRouteId(result.recommended_route_id);
    } catch (err) {
      setApiError(err.message);
      setIsEditingTrip(true);
      setMobileTab("form");
    } finally {
      setIsLoading(false);
    }
  }

  function handleSelectRoute(routeId) {
    setActiveRouteId(routeId);
    setMobileTab("map");
  }

  const showSidebarOnMobile = mobileTab === "form" || mobileTab === "results";
  const isFormCollapsed = !isEditingTrip && (isLoading || Boolean(analysis));

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#EEF2F6] lg:flex-row">
      {/* Mobile View Switcher (< lg) */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-gradient-to-r from-[#EFF6FF] via-white to-[#F8FAFC] px-3 py-2.5 lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white shadow-xs">
            <Truck className="h-4 w-4" />
          </div>
          <span className="truncate text-xs font-bold text-slate-900 sm:text-sm">
            Truck Weather Router
          </span>
        </div>

        <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setIsEditingTrip(true);
              setMobileTab("form");
            }}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
              mobileTab === "form" ? "bg-white text-[#2563EB] shadow-2xs" : "text-slate-600"
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            Form
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("results")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
              mobileTab === "results" ? "bg-white text-[#2563EB] shadow-2xs" : "text-slate-600"
            }`}
          >
            <RouteIcon className="h-3.5 w-3.5" />
            Results
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("map")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
              mobileTab === "map" ? "bg-white text-[#2563EB] shadow-2xs" : "text-slate-600"
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" />
            Map
          </button>
        </div>
      </div>

      {/* Left Sidebar: 3-Tier Surface System */}
      <aside
        className={`${
          showSidebarOnMobile ? "flex flex-1 lg:flex-none" : "hidden lg:flex"
        } w-full shrink-0 flex-col border-r border-slate-300/80 bg-[#EEF2F6] lg:h-full lg:w-[430px]`}
      >
        <header className="hidden items-center gap-3 border-b border-slate-200 bg-gradient-to-r from-[#EFF6FF] via-white to-[#F8FAFC] px-5 py-4 lg:flex">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2563EB] text-white shadow-sm ring-4 ring-blue-50">
            <Truck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Weather-Aware Truck Routing
            </h1>
            <p className="text-xs text-slate-600">
              Corridor safety by wind, rain, snow & load weight
            </p>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <div className={mobileTab === "results" ? "hidden lg:block" : "block"}>
            <TripForm
              origin={origin}
              destination={destination}
              onOriginChange={setOrigin}
              onDestinationChange={setDestination}
              onAnalyze={handleAnalyzeRoutes}
              isLoading={isLoading}
              isCollapsed={isFormCollapsed}
              onExpandEdit={() => {
                setIsEditingTrip(true);
                setMobileTab("form");
              }}
            />
          </div>

          {apiError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {apiError}
            </div>
          )}

          <div className={mobileTab === "form" && (isLoading || analysis) ? "hidden lg:block" : "block"}>
            <RouteSummaryList
              analysis={analysis}
              isLoading={isLoading}
              activeRouteId={activeRouteId}
              onSelectRoute={handleSelectRoute}
            />
          </div>
        </div>
      </aside>

      {/* Right Pane: MapLibre + Floating Glassmorphic HUD */}
      <main
        className={`${
          mobileTab === "map" ? "flex" : "hidden lg:flex"
        } relative flex-1`}
      >
        <TruckRouteMap
          analysis={analysis}
          activeRouteId={activeRouteId}
          selectedOrigin={origin}
          selectedDestination={destination}
        />
      </main>
    </div>
  );
}
