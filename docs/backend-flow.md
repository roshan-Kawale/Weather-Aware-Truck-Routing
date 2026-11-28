# Weather-Aware Truck Routing — Detailed Backend Flow (Django)

This document breaks down the **Django + Django REST Framework** backend architecture (hosted on **Render**): the internal API endpoints we expose, the external APIs we call, and the step-by-step business logic inside the backend.

---

## 1. Backend API Endpoints We Expose

1. **`GET /api/health/`**
   - **Purpose:** Simple health check endpoint used by Render and by the frontend to verify the backend is awake.
2. **`GET /api/geocode/?q=<search_text>`**
   - **Purpose:** Address autocomplete proxy to **Nominatim (OpenStreetMap)**.
   - **Why on Backend:** Nominatim requires a custom `User-Agent` header (which browsers block overriding) and strict rate limiting. Proxying through Django keeps our app compliant and fast.
   - **Logic:** Require at least 3 characters, check a short-term Django cache for repeated queries, call Nominatim's search endpoint, and return a clean list of matching places (`label`, `lat`, `lon`).
3. **`POST /api/analyze-routes/`**
   - **Purpose:** Main endpoint that accepts trip inputs (`origin` and `destination` as selected `{label, lat, lon}` objects, `departure_time`, `load_weight_lbs`, `interval_miles`) and returns the 3 evaluated routes, checkpoint weather/risks, recommendation, `No Travel` warning flag, and the 0–48 hour heatmap corridor dataset.

---

## 2. External APIs Called by the Backend

- **Nominatim (OpenStreetMap) Search API:** Called by `GET /api/geocode/` to power the frontend address autocomplete dropdown (returning verified `label`, `lat`, `lon` choices).
- **TomTom Calculate Route API:** Generates up to 3 truck-friendly routes (`travelMode=truck`, `vehicleWeight` in kg, `maxAlternatives=2`, `departAt` timestamp).
- **Open-Meteo Forecast API:** Fetches hourly wind speed, rain, and snowfall forecasts in bulk using batch coordinate requests.

---

## 3. Step-by-Step Backend Execution Flow (`POST /api/analyze-routes/`)

### Step 1: Input, Coordinate & Departure Window Validation
- **Tools:** Django REST Framework Serializer.
- **Logic:**
  - Require both `origin` and `destination` to include valid numeric `lat` and `lon` coordinates (from the user's autocomplete selection) plus a display `label`. Reject plain text without coordinates.
  - Ensure `lat` is between `-90` and `90`, `lon` is between `-180` and `180`, and `origin` and `destination` are not the same location.
  - Ensure `interval_miles` is strictly one of `10`, `25`, or `50`.
  - Ensure `load_weight_lbs` is a valid number `>= 0`.
  - Parse `departure_time` as a timezone-aware timestamp and confirm it falls between **now** (with a small grace buffer like 15 minutes) and **+4 days from today**. Reject requests outside this window with a clear `400` error message.

### Step 2: Fetching Up to 3 Truck Routes
- **API:** **TomTom Calculate Route API**.
- **Logic:**
  - Convert `load_weight_lbs` into kilograms (`lbs × 0.453592`) and pass it as `vehicleWeight` along with `travelMode=truck`, `maxAlternatives=2` (which yields 1 main route + up to 2 alternatives = 3 routes), and `departAt` set to the user's departure timestamp.
  - Extract each route's polyline coordinates, total distance (convert meters to miles), total travel duration (in seconds), and leg/point timing details.
  - If TomTom returns fewer than 3 routes (for example, on short or single-highway trips), keep processing cleanly with the routes returned rather than failing.
  - Handle TomTom rate/timeout errors gracefully with a clean `502/503` response.

### Step 3: Sampling Checkpoints & Calculating Arrival Times (ETAs)
- **Tools:** Python Haversine distance calculations (no external API needed).
- **Logic:**
  - Walk along each route's coordinate list segment by segment, adding up distance in miles and travel time in seconds (scaled smoothly to match TomTom's total route duration).
  - Always place the first checkpoint at **mile 0** (`ETA = departure_time`).
  - Every time the cumulative distance crosses a multiple of the selected interval (`10`, `25`, or `50` miles), linearly interpolate the exact latitude, longitude, and elapsed seconds along that segment to create a checkpoint, and compute `ETA = departure_time + elapsed_seconds`.
  - Always add the final destination point as the last checkpoint and store the actual distance span each checkpoint covers (important for accurate risk-mile totals at the end).

### Step 4: Building the Trip Corridor Grid (for the 0–48h Heatmap)
- **Tools:** Pure Python coordinate geometry.
- **Logic:**
  - Compute a bounding box around all 3 routes combined and add a small padding buffer (around 25–40 miles) so the corridor around the routes is included.
  - Generate an evenly spaced grid of latitude/longitude points across that corridor, filtering out points that lie too far away from any of the 3 routes so we keep the payload compact and weather requests fast (typically around 60–120 corridor grid points).

### Step 5: Batch-Fetching Hourly Weather Forecasts
- **API:** **Open-Meteo Forecast API**.
- **Logic:**
  - Determine how many forecast days are needed to cover both the **4-day departure window + full multi-day trip duration** (for checkpoints that go past 48 hours) and the **0–48 hour heatmap window** from departure. Requesting up to `7`–`10` `forecast_days` covers everything in one pass.
  - Request `wind_speed_10m` (in `mph`), `rain`, and `snowfall` (making sure snow values are converted into `inches/hr` if Open-Meteo returns snowfall in `cm`).
  - Group all checkpoint coordinates and corridor grid coordinates into Open-Meteo **batch requests** (multiple comma-separated `latitude` and `longitude` pairs per call) instead of one-by-one HTTP requests.
  - Cache weather responses briefly in Django memory (e.g., 10–15 minutes keyed by rounded coordinates) to keep Render responsive and prevent unnecessary repeat calls.

### Step 6: Matching Checkpoint ETAs & Running the Risk + Load Rule Engine
- **Tools:** Pure Python business-logic service.
- **Logic (Per Checkpoint):**
  - Match the checkpoint's `ETA` (even if beyond 48 hours) to the nearest hourly timestamp in Open-Meteo's forecast array.
  - Score **Wind**, **Rain**, and **Snow** individually against the required thresholds (`Low`, `Moderate`, `High`, `Severe`, `No Travel`).
  - Apply **Truck Load Weight Rules** to Wind:
    - Wind `>= 55 mph` → `No Travel` (for any load).
    - Wind `45–54 mph` and `load_weight_lbs > 30,000` → upgrade to `No Travel`.
    - Wind `35–44 mph` and `load_weight_lbs > 40,000` → upgrade to `Severe`.
  - Set the checkpoint's final risk level to the **worst (highest) severity** across Wind (after load adjustment), Rain, and Snow. Also assign a numeric score (`Low=1`, `Moderate=2`, `High=3`, `Severe=4`, `No Travel=5`) and a short human-readable reason (such as `"48 mph wind + >30,000 lb load"`).
- **Logic (Per Corridor Grid Point, Hours 0–48):**
  - Starting at `departure_time`, for every hour `t` from `0` to `48`, apply the same combined weather + load risk scoring at each grid point and normalize it into an intensity value (e.g., `0.0` to `1.0`) for MapLibre's smooth WebGL heatmap.

### Step 7: Aggregating Route Summaries, Warning Banner Flag & Recommendation
- **Tools:** Pure Python aggregation & ranking service.
- **Logic:**
  - For each route, calculate:
    - `no_travel_checkpoints` count and `no_travel_miles`
    - `severe_miles`, `high_miles`, `moderate_miles`, `low_miles` (summing the mile spans of checkpoints in each category)
    - `average_risk_score` across all checkpoints on that route
  - Check whether **all returned routes** have at least one `No Travel` checkpoint; if yes, set `all_routes_no_travel = true`.
  - Rank the routes using this strict priority order:
    1. Fewest `No Travel` checkpoints / miles
    2. Fewest `Severe` miles
    3. Fewest `High` miles
    4. Lowest average risk score
    5. Shortest travel time
  - Pick the #1 ranked route as recommended and generate a short explanation string describing why it was chosen.

### Step 8: Returning the Final JSON Payload & Deployment Setup
- **Tools:** Django REST Framework Response, `django-cors-headers`, Render environment variables.
- **Logic:**
  - Configure CORS on Django so only our **Vercel** frontend domain (plus `localhost` during development) can call the API.
  - Store `TOMTOM_API_KEY`, `SECRET_KEY`, and allowed origins in Render environment variables.
  - Return one clean JSON response containing:
    - Resolved `origin` and `destination`
    - `all_routes_no_travel` flag
    - `recommended_route_id` and `recommendation_reason`
    - The evaluated `routes` (geometry, distance, duration, summary metrics, and full `checkpoints` array)
    - `heatmap_corridor` (list of grid coordinates and their 0–48 hourly risk intensity arrays)
