const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

/** Ping the backend health endpoint so Render wakes up before form submission. */
export async function wakeUpBackend() {
  try {
    await fetch(`${API_BASE_URL}/api/health/`);
  } catch {
    // Background wake-up failures are non-blocking.
  }
}

/** Fetch matching US address suggestions from the backend Nominatim proxy. */
export async function searchAddressSuggestions(query, signal) {
  const params = new URLSearchParams({ q: query });
  const response = await fetch(`${API_BASE_URL}/api/geocode/?${params}`, {
    signal,
  });
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Unable to search addresses right now.");
  }
  return data.results || [];
}

/** Submit validated trip details to analyze 3 truck routes, weather risks, and heatmap. */
export async function analyzeTruckRoutes(payload) {
  const response = await fetch(`${API_BASE_URL}/api/analyze-routes/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Failed to analyze routes. Please try again.");
  }
  return data;
}
