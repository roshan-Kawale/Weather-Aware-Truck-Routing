import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, MapPin, X } from "lucide-react";
import { searchAddressSuggestions } from "../api/routingApi";

function splitDisplayLabel(label) {
  const parts = label
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length <= 1) {
    return { primary: label, secondary: "" };
  }
  if (parts.length === 2) {
    return { primary: parts[0], secondary: parts[1] };
  }
  if (parts.length === 3) {
    return { primary: `${parts[0]}, ${parts[1]}`, secondary: parts[2] };
  }
  if (parts.length === 4) {
    return {
      primary: `${parts[0]}, ${parts[2]}`,
      secondary: `${parts[1]}, ${parts[3]}`,
    };
  }
  return {
    primary: `${parts[0]}, ${parts[1]}`,
    secondary: parts.slice(2).join(", "),
  };
}

function renderHighlightedText(text, query) {
  const tokens = query
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);

  if (tokens.length === 0) {
    return text;
  }

  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "ig");
  const segments = text.split(regex);

  return segments.map((segment, idx) => {
    const isMatch = tokens.some(
      (token) => token.toLowerCase() === segment.toLowerCase()
    );
    return isMatch ? (
      <span key={idx} className="font-bold text-[#2563EB]">
        {segment}
      </span>
    ) : (
      <span key={idx}>{segment}</span>
    );
  });
}

export default function AddressAutocompleteInput({
  id,
  ariaLabel,
  placeholder,
  selectedLocation,
  onSelectLocation,
  onFocusField,
  onBlurField,
  onDropdownOpenChange,
  isFocused,
  disabled,
}) {
  const [query, setQuery] = useState(selectedLocation?.label || "");
  const [suggestions, setSuggestions] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [lookupError, setLookupError] = useState("");
  const [hasBlurWarning, setHasBlurWarning] = useState(false);
  const containerRef = useRef(null);

  // Sync input text whenever parent swaps or resets selected location.
  useEffect(() => {
    setQuery(selectedLocation?.label || "");
    if (selectedLocation) {
      setHasBlurWarning(false);
    }
  }, [selectedLocation]);

  // Notify parent when suggestion dropdown opens or closes.
  useEffect(() => {
    const dropdownVisible = isOpen && suggestions.length > 0;
    onDropdownOpenChange?.(dropdownVisible);
  }, [isOpen, suggestions.length, onDropdownOpenChange]);

  // Close dropdown menu when clicking outside this input or its dropdown.
  useEffect(() => {
    function handleOutsideClick(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // Debounce Nominatim queries and abort stale requests while typing.
  useEffect(() => {
    const trimmed = query.trim();
    if (selectedLocation && trimmed === selectedLocation.label) {
      return;
    }
    if (trimmed.length < 3) {
      setSuggestions([]);
      setActiveIndex(-1);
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
        setActiveIndex(results.length > 0 ? 0 : -1);
        setIsOpen(true);
      } catch (err) {
        if (err.name !== "AbortError") {
          setLookupError(err.message);
          setSuggestions([]);
          setActiveIndex(-1);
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
    setHasBlurWarning(false);
    if (selectedLocation) {
      onSelectLocation(null);
    }
    setIsOpen(true);
  }

  function handleSelectSuggestion(option) {
    setQuery(option.label);
    setSuggestions([]);
    setActiveIndex(-1);
    setIsOpen(false);
    setLookupError("");
    setHasBlurWarning(false);
    onSelectLocation(option);
  }

  function handleClearInput() {
    setQuery("");
    setSuggestions([]);
    setActiveIndex(-1);
    setIsOpen(false);
    setLookupError("");
    setHasBlurWarning(false);
    onSelectLocation(null);
  }

  function handleInputBlur() {
    onBlurField?.();
    setIsOpen(false);
    if (query.trim().length > 0 && !selectedLocation) {
      setHasBlurWarning(true);
    }
  }

  function handleKeyDown(event) {
    if (!isOpen || suggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const chosen = suggestions[activeIndex >= 0 ? activeIndex : 0];
      if (chosen) {
        handleSelectSuggestion(chosen);
      }
    } else if (event.key === "Escape") {
      setIsOpen(false);
    }
  }

  const rowHighlightClass = isFocused
    ? "bg-[#EFF6FF]/65 ring-1 ring-inset ring-blue-300 rounded-lg px-2 -mx-2"
    : hasBlurWarning
      ? "bg-amber-50/70 ring-1 ring-inset ring-amber-300 rounded-lg px-2 -mx-2"
      : "";

  return (
    <div ref={containerRef} className={`transition ${rowHighlightClass}`}>
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          aria-label={ariaLabel}
          value={query}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            onFocusField?.();
            setHasBlurWarning(false);
            if (suggestions.length > 0) setIsOpen(true);
          }}
          onBlur={handleInputBlur}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          title={selectedLocation?.label || ""}
          className="w-full truncate bg-transparent py-2.5 pr-14 text-sm text-slate-900 placeholder:text-slate-400 outline-none"
        />

        <div className="absolute right-0 flex items-center gap-1">
          {isSearching ? (
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          ) : selectedLocation ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          ) : null}

          {query && !disabled && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleClearInput();
              }}
              aria-label={`Clear ${ariaLabel}`}
              className="rounded-full p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {lookupError && <p className="pb-1.5 text-[11px] text-red-600">{lookupError}</p>}

      {!lookupError && hasBlurWarning && (
        <p className="pb-1.5 text-[11px] font-medium text-amber-700">
          Please select an address from the suggested list.
        </p>
      )}

      {/* Full-Width Dropdown anchored to the outer Origin/Destination Card */}
      {isOpen && suggestions.length > 0 && (
        <div className="absolute top-full right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-[#CBD5E1] bg-white shadow-xl shadow-slate-900/12">
          <div className="border-b border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
            Suggested Locations • Select to Confirm
          </div>

          <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto py-0.5">
            {suggestions.map((option, idx) => {
              const { primary, secondary } = splitDisplayLabel(option.label);
              const isRowActive = idx === activeIndex;

              return (
                <li key={`${option.lat}-${option.lon}-${idx}`}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestion(option);
                    }}
                    className={`group flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors ${
                      isRowActive ? "bg-blue-50/80" : "hover:bg-slate-50"
                    }`}
                  >
                    <div
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        isRowActive
                          ? "bg-blue-100 text-blue-600"
                          : "bg-slate-100 text-slate-500 group-hover:bg-blue-100 group-hover:text-blue-600"
                      }`}
                    >
                      <MapPin className="h-3.5 w-3.5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {renderHighlightedText(primary, query)}
                      </p>
                      {secondary && (
                        <p className="truncate text-xs text-slate-500">{secondary}</p>
                      )}
                    </div>

                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-opacity ${
                        isRowActive
                          ? "border-blue-200 bg-blue-50 text-blue-700 opacity-100"
                          : "border-slate-200 bg-slate-50 text-slate-500 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      ↵ Enter
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
