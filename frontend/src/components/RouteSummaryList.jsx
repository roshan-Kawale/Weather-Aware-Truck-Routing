import { AlertTriangle, Award, Clock, Route as RouteIcon } from "lucide-react";

function formatDuration(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

export default function RouteSummaryList({
  analysis,
  activeRouteId,
  onSelectRoute,
}) {
  if (!analysis) {
    return null;
  }

  return (
    <div className="space-y-3 border-t border-slate-200 pt-4">
      {analysis.all_routes_no_travel && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-600 p-3 text-white shadow-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="text-xs leading-relaxed">
            <p className="font-bold">DANGER: All Routes Hit No-Travel Conditions</p>
            <p className="mt-0.5 text-red-100">
              Every available route crosses severe weather or load-limit hazards. Delay
              departure if possible; the least hazardous option is highlighted below.
            </p>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-950">
        <p className="font-semibold text-blue-900">Route Recommendation</p>
        <p className="mt-1 leading-relaxed text-blue-800">
          {analysis.recommendation_reason}
        </p>
      </div>

      <div className="space-y-2.5">
        {analysis.routes.map((route) => {
          const isActive = route.id === activeRouteId;
          const summary = route.summary;

          return (
            <button
              key={route.id}
              type="button"
              onClick={() => onSelectRoute(route.id)}
              className={`w-full rounded-xl border p-3 text-left transition ${
                isActive
                  ? "border-blue-600 bg-white ring-2 ring-blue-100 shadow-sm"
                  : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{route.name}</span>
                  {route.is_recommended && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      <Award className="h-3 w-3" />
                      Recommended
                    </span>
                  )}
                </div>
                <span className="text-xs font-medium text-slate-500">
                  #{route.rank}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  {formatDuration(route.travel_time_minutes)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <RouteIcon className="h-3.5 w-3.5 text-slate-400" />
                  {route.total_miles} mi
                </span>
                <span>Avg Risk: {summary.average_risk_score}</span>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center text-[11px]">
                <div className="rounded-md bg-red-950/10 px-1.5 py-1 text-red-950">
                  <span className="block font-bold">
                    {summary.no_travel_checkpoints} ({summary.no_travel_miles} mi)
                  </span>
                  <span>No Travel</span>
                </div>
                <div className="rounded-md bg-red-50 px-1.5 py-1 text-red-700">
                  <span className="block font-bold">{summary.severe_miles} mi</span>
                  <span>Severe</span>
                </div>
                <div className="rounded-md bg-orange-50 px-1.5 py-1 text-orange-700">
                  <span className="block font-bold">{summary.high_miles} mi</span>
                  <span>High</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
