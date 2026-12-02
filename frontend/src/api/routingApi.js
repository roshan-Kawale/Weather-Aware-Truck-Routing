const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const OPEN_METEO_BATCH_SIZE = 100;

/** Ping the backend health endpoint so Render wakes up before form submission. */
export async function wakeUpBackend() {
  try {
    await fetch(`${API_BASE_URL}/api/health/`);
  } catch {
    // Background wake-up failures are non-blocking.
  }
}

/** Fetch matching worldwide address suggestions from the backend TomTom Search proxy. */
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

/** Batch-fetch hourly Open-Meteo forecasts directly from the user's browser. */
async function fetchOpenMeteoWeatherInBrowser(weatherCoords, forecastDays) {
  let weatherTimes = [];
  const weatherByKey = {};

  for (let i = 0; i < weatherCoords.length; i += OPEN_METEO_BATCH_SIZE) {
    const chunk = weatherCoords.slice(i, i + OPEN_METEO_BATCH_SIZE);
    const params = new URLSearchParams({
      latitude: chunk.map((c) => c.lat).join(","),
      longitude: chunk.map((c) => c.lon).join(","),
      hourly: "wind_speed_10m,rain,snowfall",
      wind_speed_unit: "mph",
      precipitation_unit: "inch",
      timezone: "UTC",
      forecast_days: String(forecastDays),
    });

    const response = await fetch(`${OPEN_METEO_URL}?${params}`);
    if (!response.ok) {
      throw new Error(
        `Weather forecast request failed (${response.status}). Please try again.`
      );
    }

    const rawData = await response.json();
    const entries = Array.isArray(rawData) ? rawData : [rawData];

    chunk.forEach((coord, idx) => {
      const hourly = entries[idx]?.hourly || {};
      if (weatherTimes.length === 0 && Array.isArray(hourly.time)) {
        weatherTimes = hourly.time;
      }
      weatherByKey[coord.key] = {
        wind: hourly.wind_speed_10m || [],
        rain: hourly.rain || [],
        snow: hourly.snowfall || [],
      };
    });
  }

  return { weatherTimes, weatherByKey };
}

/** Run Option B flow: Django prepares truck routes -> browser fetches Open-Meteo -> Django scores risk. */
export async function analyzeTruckRoutes(payload) {
  const prepResponse = await fetch(`${API_BASE_URL}/api/prepare-routes/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const prepared = await prepResponse.json();
  if (!prepResponse.ok) {
    throw new Error(
      prepared.error || "Failed to generate truck routes. Please try again."
    );
  }

  const { weatherTimes, weatherByKey } = await fetchOpenMeteoWeatherInBrowser(
    prepared.weather_coords || [],
    prepared.forecast_days || 5
  );

  const evalResponse = await fetch(`${API_BASE_URL}/api/evaluate-weather/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      origin: prepared.origin,
      destination: prepared.destination,
      departure_time: prepared.departure_time,
      load_weight_lbs: prepared.load_weight_lbs,
      interval_miles: prepared.interval_miles,
      routes: prepared.routes,
      grid_info: prepared.grid_info,
      weather_times: weatherTimes,
      weather_by_key: weatherByKey,
    }),
  });

  const scored = await evalResponse.json();
  if (!evalResponse.ok) {
    throw new Error(
      scored.error || "Failed to evaluate weather risks. Please try again."
    );
  }
  return scored;
}
