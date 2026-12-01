import { useCallback, useMemo, useState } from "react";
import {
  ArrowUpDown,
  ChevronDown,
  Flag,
  Loader2,
  Navigation,
  Pencil,
  SlidersHorizontal,
  Truck,
} from "lucide-react";
import AddressAutocompleteInput from "./AddressAutocompleteInput";

function formatLocalDateTimeInput(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function shortenLocationLabel(label) {
  if (!label) return "";
  const parts = label.split(",").map((part) => part.trim());
  if (parts.length <= 2) return label;
  return `${parts[0]}, ${parts[1]}`;
}

function formatWeightPill(weightStr) {
  const val = Number(weightStr);
  if (Number.isNaN(val)) return "0 lbs";
  if (val >= 1000) return `${Math.round(val / 100) / 10}k lbs`;
  return `${val} lbs`;
}

export default function TripForm({
  origin,
  destination,
  onOriginChange,
  onDestinationChange,
  onAnalyze,
  isLoading,
  isCollapsed,
  onExpandEdit,
}) {
  const [loadWeight, setLoadWeight] = useState("35000");
  const [intervalMiles, setIntervalMiles] = useState(25);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [focusedField, setFocusedField] = useState(null);
  const [openDropdownField, setOpenDropdownField] = useState(null);
  const [formError, setFormError] = useState("");

  const { minDeparture, maxDeparture, initialDeparture } = useMemo(() => {
    const now = new Date();
    const maxDate = new Date(now.getTime() + 4 * 24 * 60 * 60 * 1000);
    return {
      minDeparture: formatLocalDateTimeInput(now),
      maxDeparture: formatLocalDateTimeInput(maxDate),
      initialDeparture: formatLocalDateTimeInput(now),
    };
  }, []);

  const [departureTime, setDepartureTime] = useState(initialDeparture);

  const formattedDeparturePreview = useMemo(() => {
    const dt = new Date(departureTime);
    if (Number.isNaN(dt.getTime())) return "";
    return dt.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }, [departureTime]);

  function handleSwapLocations() {
    onOriginChange(destination);
    onDestinationChange(origin);
  }

  function handleSubmit(event) {
    event.preventDefault();
    setFormError("");

    if (!origin || !destination) {
      setFormError("Select both origin and destination from the suggestions.");
      return;
    }

    const parsedWeight = Number(loadWeight);
    if (Number.isNaN(parsedWeight) || parsedWeight < 0) {
      setFormError("Load weight must be 0 or greater.");
      return;
    }

    const chosenDate = new Date(departureTime);
    const minMs = Date.now() - 15 * 60 * 1000;
    const maxMs = Date.now() + 4 * 24 * 60 * 60 * 1000 + 15 * 60 * 1000;
    if (
      Number.isNaN(chosenDate.getTime()) ||
      chosenDate.getTime() < minMs ||
      chosenDate.getTime() > maxMs
    ) {
      setFormError("Departure time must be between now and 4 days from today.");
      return;
    }

    onAnalyze({
      origin,
      destination,
      departure_time: chosenDate.toISOString(),
      load_weight_lbs: parsedWeight,
      interval_miles: intervalMiles,
    });
  }

  const handleOriginDropdownChange = useCallback((open) => {
    setOpenDropdownField((prev) => (open ? "origin" : prev === "origin" ? null : prev));
  }, []);

  const handleDestinationDropdownChange = useCallback((open) => {
    setOpenDropdownField((prev) =>
      open ? "destination" : prev === "destination" ? null : prev
    );
  }, []);

  if (isCollapsed && origin && destination) {
    return (
      <div className="rounded-xl border border-[#CBD5E1] bg-[#F1F5F9] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900">
              {shortenLocationLabel(origin.label)} → {shortenLocationLabel(destination.label)}
            </p>
            <p className="tabular-nums mt-0.5 text-xs text-slate-600">
              {formattedDeparturePreview} • {formatWeightPill(loadWeight)} • {intervalMiles} mi grid
            </p>
          </div>
          <button
            type="button"
            onClick={onExpandEdit}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-blue-300 hover:text-blue-600"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </button>
        </div>
      </div>
    );
  }

  const canSubmit = Boolean(origin && destination) && !isLoading;
  const isAnyDropdownOpen = Boolean(openDropdownField);

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {/* Connected Origin & Destination Card */}
      <div className="relative z-30 rounded-xl border border-slate-200 bg-white pr-6 pl-3 shadow-xs">
        <div className="flex items-stretch gap-3">
          {/* Vertical Route Timeline Connector with Origin & Destination Icons */}
          <div className="flex flex-col items-center py-2.5">
            <span
              title="Origin"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-[#2563EB]"
            >
              <Truck className="h-3.5 w-3.5" />
            </span>
            <div className="my-1 w-0 flex-1 border-l-2 border-dotted border-slate-300" />
            <span
              title="Destination"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-red-200 bg-red-50 text-[#DC2626]"
            >
              <Flag className="h-3.5 w-3.5" />
            </span>
          </div>

          {/* Inputs Stack */}
          <div className="min-w-0 flex-1 divide-y divide-slate-100 py-0.5">
            <AddressAutocompleteInput
              id="origin-input"
              ariaLabel="Origin"
              placeholder="Origin city or address (e.g. Chicago or Berlin)"
              selectedLocation={origin}
              onSelectLocation={onOriginChange}
              isFocused={focusedField === "origin"}
              onFocusField={() => setFocusedField("origin")}
              onBlurField={() =>
                setFocusedField((prev) => (prev === "origin" ? null : prev))
              }
              onDropdownOpenChange={handleOriginDropdownChange}
              disabled={isLoading}
            />

            <AddressAutocompleteInput
              id="destination-input"
              ariaLabel="Destination"
              placeholder="Destination city or address (e.g. Denver or Paris)"
              selectedLocation={destination}
              onSelectLocation={onDestinationChange}
              isFocused={focusedField === "destination"}
              onFocusField={() => setFocusedField("destination")}
              onBlurField={() =>
                setFocusedField((prev) => (prev === "destination" ? null : prev))
              }
              onDropdownOpenChange={handleDestinationDropdownChange}
              disabled={isLoading}
            />
          </div>
        </div>

        {/* Circular Swap Button anchored on the right border */}
        <button
          type="button"
          onClick={handleSwapLocations}
          disabled={isLoading || (!origin && !destination)}
          aria-label="Swap origin and destination"
          className={`absolute top-1/2 -right-3 z-20 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-blue-300 hover:text-blue-600 disabled:opacity-40 ${
            isAnyDropdownOpen ? "pointer-events-none opacity-50" : ""
          }`}
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Inline Departure & Load Weight */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xs">
          <div className="flex items-center justify-between gap-1">
            <label
              htmlFor="departure-input"
              className="text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              Departure
            </label>
            <span className="tabular-nums text-[10px] font-medium text-blue-600">
              {formattedDeparturePreview}
            </span>
          </div>
          <input
            id="departure-input"
            type="datetime-local"
            value={departureTime}
            min={minDeparture}
            max={maxDeparture}
            onChange={(e) => setDepartureTime(e.target.value)}
            disabled={isLoading}
            className="tabular-nums mt-1 w-full bg-transparent text-xs font-medium text-slate-900 outline-none"
          />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xs">
          <label
            htmlFor="weight-input"
            className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500"
          >
            Load Weight
          </label>
          <div className="mt-1 flex items-center gap-1">
            <input
              id="weight-input"
              type="number"
              min="0"
              step="500"
              value={loadWeight}
              onChange={(e) => setLoadWeight(e.target.value)}
              disabled={isLoading}
              className="tabular-nums w-full bg-transparent text-sm font-semibold text-slate-900 outline-none"
            />
            <span className="shrink-0 text-xs font-semibold text-slate-400">lbs</span>
          </div>
        </div>
      </div>

      {/* Progressive Disclosure: Advanced Options (Checkpoint Interval) */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <button
          type="button"
          onClick={() => setIsAdvancedOpen((prev) => !prev)}
          className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50/80"
        >
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
            Advanced Options
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <span className="tabular-nums rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-700">
              {intervalMiles} mi interval
            </span>
            <ChevronDown
              className={`h-4 w-4 transition-transform ${
                isAdvancedOpen ? "rotate-180" : ""
              }`}
            />
          </span>
        </button>

        {isAdvancedOpen && (
          <div className="border-t border-slate-100 px-3 py-2.5">
            <p className="mb-1.5 text-[11px] font-medium text-slate-500">
              Weather Checkpoint Interval
            </p>
            <div className="grid grid-cols-3 gap-2">
              {[10, 25, 50].map((miles) => (
                <button
                  key={miles}
                  type="button"
                  disabled={isLoading}
                  onClick={() => setIntervalMiles(miles)}
                  className={`tabular-nums rounded-lg border py-1.5 text-xs font-semibold transition ${
                    intervalMiles === miles
                      ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {miles} miles
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {formError && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {formError}
        </p>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
      >
        {isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Analyzing Routes & Weather...
          </>
        ) : (
          <>
            <Navigation className="h-4 w-4" />
            Find Safest Route
          </>
        )}
      </button>
    </form>
  );
}
