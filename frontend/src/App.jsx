import { useEffect, useState } from "react";
import { Truck } from "lucide-react";
import { analyzeTruckRoutes, wakeUpBackend } from "./api/routingApi";
import RouteSummaryList from "./components/RouteSummaryList";
import TripForm from "./components/TripForm";
import TruckRouteMap from "./components/TruckRouteMap";

export default function App() {
  const [analysis, setAnalysis] = useState(null);
  const [activeRouteId, setActiveRouteId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [apiError, setApiError] = useState("");

  useEffect(() => {
    wakeUpBackend();
  }, []);

  async function handleAnalyzeRoutes(payload) {
    setIsLoading(true);
    setApiError("");
    try {
      const result = await analyzeTruckRoutes(payload);
      setAnalysis(result);
      setActiveRouteId(result.recommended_route_id);
    } catch (err) {
      setApiError(err.message);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 lg:flex-row">
      {/* Left Sidebar: Trip Controls & Route Summaries */}
      <aside className="flex max-h-[52vh] w-full shrink-0 flex-col border-b border-slate-200 bg-white lg:max-h-full lg:w-[420px] lg:border-r lg:border-b-0">
        <header className="flex items-center gap-2.5 border-b border-slate-200 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Truck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              Weather-Aware Truck Routing
            </h1>
            <p className="text-xs text-slate-500">
              Safest corridor analysis by wind, rain, snow & load weight
            </p>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <TripForm onAnalyze={handleAnalyzeRoutes} isLoading={isLoading} />

          {apiError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {apiError}
            </div>
          )}

          <RouteSummaryList
            analysis={analysis}
            activeRouteId={activeRouteId}
            onSelectRoute={setActiveRouteId}
          />
        </div>
      </aside>

      {/* Right Pane: Interactive MapLibre Map + 0-48h Heatmap */}
      <main className="relative flex-1">
        <TruckRouteMap analysis={analysis} activeRouteId={activeRouteId} />
      </main>
    </div>
  );
}
