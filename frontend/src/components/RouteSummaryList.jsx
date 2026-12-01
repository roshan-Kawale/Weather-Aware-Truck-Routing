import {
  AlertTriangle,
  Award,
  Clock,
  Route as RouteIcon,
  ShieldCheck,
} from "lucide-react";

function formatDuration(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

function formatMiles(miles) {
  return `${Math.round(miles).toLocaleString()} mi`;
}

function buildInsightBadge(route, fastestSeconds) {
  const summary = route.summary;
  if (
    summary.no_travel_checkpoints === 0 &&
    summary.severe_miles === 0 &&
    summary.high_miles === 0
  ) {
    return "Safest corridor • Zero severe or high weather exposure";
  }
  const extraMin = Math.round((route.travel_time_seconds - fastestSeconds) / 60);
  if (extraMin <= 0) {
    return "Lowest weather exposure on the fastest corridor";
  }
  return `Safest corridor • +${extraMin}m detour avoids heavier risk`;
}

function getCardLeftAccentClass(route) {
  const summary = route.summary;
  if (summary.no_travel_checkpoints > 0 || summary.severe_miles > 0) {
    return "border-l-4 border-l-rose-500";
  }
  if (summary.high_miles > 0 || summary.moderate_miles > 0) {
    return "border-l-4 border-l-amber-500";
  }
  if (route.is_recommended) {
    return "border-l-4 border-l-emerald-500";
  }
  return "border-l-4 border-l-slate-400";
}

function RouteSkeletonList() {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">
        <span className="h-2 w-2 animate-ping rounded-full bg-blue-600" />
        Calculating truck routes & hourly weather...
      </div>

      {[1, 2, 3].map((item) => (
        <div
          key={item}
          className="animate-pulse rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <div className="h-4 w-24 rounded bg-slate-200" />
            <div className="h-4 w-12 rounded-full bg-slate-100" />
          </div>
          <div className="mt-3 flex gap-4">
            <div className="h-3 w-16 rounded bg-slate-200" />
            <div className="h-3 w-16 rounded bg-slate-200" />
            <div className="h-3 w-20 rounded bg-slate-100" />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="h-11 rounded-lg bg-slate-100" />
            <div className="h-11 rounded-lg bg-slate-100" />
            <div className="h-11 rounded-lg bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function RouteSummaryList({
  analysis,
  isLoading,
  activeRouteId,
  onSelectRoute,
}) {
  if (isLoading) {
    return <RouteSkeletonList />;
  }

  if (!analysis) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-4 text-center text-xs text-slate-500">
        Select an Origin and Destination above to compare up to 3 truck routes with
        hourly weather risk and a 0–48h corridor grid.
      </div>
    );
  }

  const fastestSeconds = Math.min(
    ...analysis.routes.map((route) => route.travel_time_seconds)
  );
  const shortestMiles = Math.min(
    ...analysis.routes.map((route) => route.total_miles)
  );

  return (
    <div className="space-y-3">
      {analysis.all_routes_no_travel && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-400 bg-red-600 p-3.5 text-white shadow-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="text-xs leading-relaxed">
            <p className="font-bold">All Routes Hit No-Travel Hazards</p>
            <p className="mt-0.5 text-red-100">
              All routes hit No Travel hazards — consider delaying departure using the
              0–48h slider.
            </p>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {analysis.routes.map((route) => {
          const isActive = route.id === activeRouteId;
          const summary = route.summary;
          const hasNoTravel = summary.no_travel_checkpoints > 0;
          const hasSevere = summary.severe_miles > 0;
          const hasHigh = summary.high_miles > 0;

          const extraMinutes = Math.round(
            (route.travel_time_seconds - fastestSeconds) / 60
          );
          const extraMiles = Math.round(route.total_miles - shortestMiles);

          return (
            <button
              key={route.id}
              type="button"
              onClick={() => onSelectRoute(route.id)}
              style={
                isActive
                  ? {
                      background:
                        "linear-gradient(180deg, #EFF6FF 0%, #FFFFFF 100%)",
                      boxShadow: "0 8px 20px -4px rgba(37, 99, 235, 0.15)",
                    }
                  : {
                      boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
                    }
              }
              className={`group w-full cursor-pointer overflow-hidden rounded-xl text-left transition-all duration-150 ${
                isActive
                  ? "border-2 border-[#2563EB]"
                  : `border border-[#E2E8F0] bg-white hover:-translate-y-px hover:border-[#93C5FD] hover:bg-[#F8FAFC] ${getCardLeftAccentClass(
                      route
                    )}`
              }`}
            >
              {route.is_recommended && (
                <div
                  className={`flex items-center justify-between gap-2 border-b border-blue-200/80 bg-[#DBEAFE] px-3.5 py-2 ${
                    isActive ? "rounded-t-[10px]" : ""
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1E40AF]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#1E40AF]" />
                    {buildInsightBadge(route, fastestSeconds)}
                  </span>
                </div>
              )}

              <div className="p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{route.name}</span>
                    {route.is_recommended && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <Award className="h-3 w-3" />
                        Recommended
                      </span>
                    )}
                    {!route.is_recommended && (extraMinutes > 0 || extraMiles > 0) && (
                      <div className="tabular-nums flex items-center gap-1">
                        {extraMinutes > 0 && (
                          <span className="rounded-md border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            +{formatDuration(extraMinutes)}
                          </span>
                        )}
                        {extraMiles > 0 && (
                          <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            +{extraMiles.toLocaleString()} mi
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="tabular-nums flex items-center gap-1.5 text-xs font-semibold">
                    {!isActive && (
                      <span className="text-[11px] text-[#2563EB] opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                        Select →
                      </span>
                    )}
                    <span
                      className={
                        isActive
                          ? "text-[#2563EB]"
                          : "text-slate-400 transition-colors duration-150 group-hover:text-[#2563EB]"
                      }
                    >
                      #{route.rank}
                    </span>
                  </div>
                </div>

                <div className="tabular-nums mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    {formatDuration(route.travel_time_minutes)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <RouteIcon className="h-3.5 w-3.5 text-slate-400" />
                    {formatMiles(route.total_miles)}
                  </span>
                </div>

                <div className="tabular-nums mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                  {/* No Travel Risk Box */}
                  <div
                    className={`rounded-lg border px-2 py-1.5 ${
                      hasNoTravel
                        ? "border-[#F43F5E] bg-[#FFE4E6] text-[#BE123C]"
                        : "border-[#D1FAE5] bg-[#ECFDF5]/60 text-emerald-900"
                    }`}
                  >
                    <span className="block font-bold">
                      {hasNoTravel
                        ? `${summary.no_travel_checkpoints} (${Math.round(summary.no_travel_miles)} mi)`
                        : "0 mi"}
                    </span>
                    <span className="mt-0.5 inline-flex items-center justify-center gap-1 text-[10px] font-medium">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          hasNoTravel ? "bg-rose-600" : "bg-emerald-500"
                        }`}
                      />
                      No Travel
                    </span>
                  </div>

                  {/* Severe Risk Box */}
                  <div
                    className={`rounded-lg border px-2 py-1.5 ${
                      hasSevere
                        ? "border-[#F97316] bg-[#FFEDD5] text-[#C2410C]"
                        : "border-[#E2E8F0] bg-white text-slate-700"
                    }`}
                  >
                    <span className="block font-bold">
                      {Math.round(summary.severe_miles)} mi
                    </span>
                    <span className="mt-0.5 inline-flex items-center justify-center gap-1 text-[10px] font-medium text-slate-500">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          hasSevere ? "bg-orange-600" : "bg-red-500"
                        }`}
                      />
                      Severe
                    </span>
                  </div>

                  {/* High Risk Box */}
                  <div
                    className={`rounded-lg border px-2 py-1.5 ${
                      hasHigh
                        ? "border-[#EAB308] bg-[#FEF3C7] text-[#A16207]"
                        : "border-[#E2E8F0] bg-white text-slate-700"
                    }`}
                  >
                    <span className="block font-bold">
                      {Math.round(summary.high_miles)} mi
                    </span>
                    <span className="mt-0.5 inline-flex items-center justify-center gap-1 text-[10px] font-medium text-slate-500">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          hasHigh ? "bg-yellow-500" : "bg-amber-400"
                        }`}
                      />
                      High
                    </span>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
