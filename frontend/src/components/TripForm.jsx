import { useMemo, useState } from "react";
import { ArrowUpDown, Loader2, Navigation } from "lucide-react";
import AddressAutocompleteInput from "./AddressAutocompleteInput";

function formatLocalDateTimeInput(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export default function TripForm({ onAnalyze, isLoading }) {
  const [origin, setOrigin] = useState(null);
  const [destination, setDestination] = useState(null);
  const [loadWeight, setLoadWeight] = useState("35000");
  const [intervalMiles, setIntervalMiles] = useState(25);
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

  function handleSwapLocations() {
    setOrigin(destination);
    setDestination(origin);
  }

  function handleSubmit(event) {
    event.preventDefault();
    setFormError("");

    if (!origin || !destination) {
      setFormError("Please select both origin and destination from the suggestions.");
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
    if (Number.isNaN(chosenDate.getTime()) || chosenDate.getTime() < minMs || chosenDate.getTime() > maxMs) {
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

  const canSubmit = Boolean(origin && destination) && !isLoading;

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div className="space-y-2.5">
        <AddressAutocompleteInput
          id="origin-input"
          label="Origin (US)"
          placeholder="Search city or address, e.g. Chicago, IL"
          selectedLocation={origin}
          onSelectLocation={setOrigin}
          disabled={isLoading}
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleSwapLocations}
            disabled={isLoading || (!origin && !destination)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            Swap
          </button>
        </div>

        <AddressAutocompleteInput
          id="destination-input"
          label="Destination (US)"
          placeholder="Search city or address, e.g. Denver, CO"
          selectedLocation={destination}
          onSelectLocation={setDestination}
          disabled={isLoading}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <div>
          <label
            htmlFor="departure-input"
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Departure (within 4 days)
          </label>
          <input
            id="departure-input"
            type="datetime-local"
            value={departureTime}
            min={minDeparture}
            max={maxDeparture}
            onChange={(e) => setDepartureTime(e.target.value)}
            disabled={isLoading}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label
            htmlFor="weight-input"
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            Load Weight (lbs)
          </label>
          <input
            id="weight-input"
            type="number"
            min="0"
            step="500"
            value={loadWeight}
            onChange={(e) => setLoadWeight(e.target.value)}
            disabled={isLoading}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
        </div>
      </div>

      <div>
        <span className="mb-1 block text-xs font-semibold text-slate-700">
          Weather Checkpoint Interval
        </span>
        <div className="grid grid-cols-3 gap-2">
          {[10, 25, 50].map((miles) => (
            <button
              key={miles}
              type="button"
              disabled={isLoading}
              onClick={() => setIntervalMiles(miles)}
              className={`rounded-lg border py-1.5 text-xs font-semibold transition ${
                intervalMiles === miles
                  ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {miles} miles
            </button>
          ))}
        </div>
      </div>

      {formError && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {formError}
        </p>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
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
