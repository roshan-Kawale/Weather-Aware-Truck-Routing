import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, MapPin } from "lucide-react";
import { searchAddressSuggestions } from "../api/routingApi";

export default function AddressAutocompleteInput({
  id,
  label,
  placeholder,
  selectedLocation,
  onSelectLocation,
  disabled,
}) {
  const [query, setQuery] = useState(selectedLocation?.label || "");
  const [suggestions, setSuggestions] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const containerRef = useRef(null);

  // Sync displayed text if parent swaps origin and destination.
  useEffect(() => {
    setQuery(selectedLocation?.label || "");
  }, [selectedLocation]);

  // Close suggestions dropdown when clicking outside the field.
  useEffect(() => {
    function handleOutsideClick(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Debounce autocomplete queries and abort stale requests while typing.
  useEffect(() => {
    const trimmed = query.trim();
    if (selectedLocation && trimmed === selectedLocation.label) {
      return;
    }
    if (trimmed.length < 3) {
      setSuggestions([]);
      setLookupError("");
      return;
    }

    const controller = new AbortController();
    const timerId = setTimeout(async () => {
      setIsSearching(true);
      setLookupError("");
      try {
        const results = await searchAddressSuggestions(trimmed, controller.signal);
        setSuggestions(results);
        setIsOpen(true);
      } catch (err) {
        if (err.name !== "AbortError") {
          setLookupError(err.message);
          setSuggestions([]);
        }
      } finally {
        setIsSearching(false);
      }
    }, 350);

    return () => {
      clearTimeout(timerId);
      controller.abort();
    };
  }, [query, selectedLocation]);

  function handleInputChange(event) {
    const nextValue = event.target.value;
    setQuery(nextValue);
    if (selectedLocation) {
      onSelectLocation(null);
    }
    setIsOpen(true);
  }

  function handleSelectSuggestion(option) {
    setQuery(option.label);
    setSuggestions([]);
    setIsOpen(false);
    setLookupError("");
    onSelectLocation(option);
  }

  const showPickHint = !selectedLocation && query.trim().length >= 3 && !isSearching;

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-slate-700">
        {label}
      </label>

      <div className="relative">
        <MapPin className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
        <input
          id={id}
          type="text"
          value={query}
          onChange={handleInputChange}
          onFocus={() => suggestions.length > 0 && setIsOpen(true)}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          className={`w-full rounded-lg border bg-white py-2 pr-9 pl-9 text-sm text-slate-900 outline-none transition ${
            selectedLocation
              ? "border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              : "border-slate-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          }`}
        />
        <div className="absolute top-2.5 right-2.5">
          {isSearching ? (
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          ) : selectedLocation ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          ) : null}
        </div>
      </div>

      {lookupError ? (
        <p className="mt-1 text-xs text-red-600">{lookupError}</p>
      ) : showPickHint ? (
        <p className="mt-1 text-xs text-amber-700">
          Select an address from the dropdown list.
        </p>
      ) : null}

      {isOpen && suggestions.length > 0 && (
        <ul className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {suggestions.map((option, idx) => (
            <li key={`${option.lat}-${option.lon}-${idx}`}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectSuggestion(option);
                }}
                className="w-full px-3 py-2 text-left text-xs text-slate-700 hover:bg-blue-50 hover:text-blue-900"
              >
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
