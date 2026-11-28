# Weather-Aware Truck Routing — End-to-End Application Flow

## Confirmed Stack & Decisions

- **Frontend:** React + MapLibre GL JS (deployed on **Vercel**)
- **Backend:** Django + Django REST Framework (deployed on **Render**)
- **Geocoding API:** Nominatim (OpenStreetMap)
- **Routing API:** TomTom Routing API (`travelMode=truck` with `vehicleWeight`)
- **Weather API:** Open-Meteo API
- **Departure Window:** Departure date restricted to within **4 days** from the current date.
- **Forecast Horizon:** Checkpoint weather evaluation handles forecasts **beyond 48 hours** if the trip lasts longer, while the heatmap slider covers **0–48 hours** starting from the selected departure time.
- **Heatmap Display:** Shows **overall weather risk intensity** (combining wind, rain, and snow) as a **smooth, blurred WebGL heatmap** generated from a grid of points covering the trip corridor.
- **No Travel Handling:** If all 3 routes contain `No Travel` conditions, display a clear **red warning banner** and still recommend the safest available route (preferring fewer `No Travel` checkpoints/miles first).

---

## End-to-End Flow (Frontend & Backend Blocks)

### Step 1: User Input & Mandatory Address Autocomplete `[Frontend]`
- **Description:** The user searches and selects both origin and destination strictly from the autocomplete dropdown, enters the departure date and time, enters load weight (in lbs), and picks the checkpoint sampling interval (`10`, `25`, or `50` miles).
- **What to use:** React form state, a date-time input with min/max bounds, and a debounced autocomplete dropdown connected to the backend's Nominatim geocode endpoint.
- **Logic:** Limit the departure date picker to **today through +4 days**. Debounce typing (around 300–500 ms) before fetching autocomplete suggestions so Nominatim is not spammed on every keystroke. Require the user to click a suggestion from the dropdown (storing its `label`, `lat`, and `lon`); if the user edits the text afterward without picking a suggestion, clear the stored coordinates and keep the submit button disabled with a short helper prompt.

### Step 2: Sending the Trip Analysis Request `[Frontend]`
- **Description:** When the user clicks "Find Safest Route," the frontend sends the verified coordinates and trip details to the Django backend and shows a loading indicator until the analysis finishes.
- **What to use:** Fetch API or Axios making a single `POST` request to the Django REST endpoint, along with a loading spinner/skeleton UI and error alert state.
- **Logic:** Send the selected `origin` and `destination` objects (`label`, `lat`, `lon`), departure timestamp in ISO format (with timezone), load weight in lbs, and checkpoint interval (`10`, `25`, or `50` miles) in one JSON payload.

### Step 3: Coordinate & Input Verification `[Backend]`
- **Description:** Validate all incoming trip fields and verify that the selected autocomplete coordinates are valid before calling TomTom or Open-Meteo. (Nominatim runs separately on the backend autocomplete endpoint so we can send the required custom `User-Agent` header and manage rate limits.)
- **What to use:** Django REST Framework Serializer.
- **Logic:** Validate that both `origin` and `destination` include valid numeric `lat`/`lon` values (within valid geographic bounds and not identical to each other), `load_weight_lbs >= 0`, `interval_miles` is `10`, `25`, or `50`, and `departure_time` falls within **today to +4 days**. Stop early with a clear `400` error if anything is invalid.

### Step 4: Generating 3 Route Options `[Backend]`
- **Description:** Request up to 3 alternative truck-friendly routes between the origin and destination.
- **What to use:** TomTom Calculate Route API with `travelMode=truck`, `vehicleWeight` (converted from `lb` to `kg` as required by TomTom), `maxAlternatives=2` (1 primary + 2 alternatives = 3 routes), and `departAt` set to the user's departure timestamp.
- **Logic:** Parse each returned route's leg points into standard coordinates, total distance (converted from meters to miles), total travel duration in seconds, and section/point-level timing. If TomTom returns fewer than 3 routes on short or isolated trips, cleanly process whatever routes are available instead of failing.

### Step 5: Sampling Checkpoints & Calculating Arrival Times (ETAs) `[Backend]`
- **Description:** Place checkpoints every 10, 25, or 50 miles along each route and calculate the exact arrival timestamp when the truck reaches every checkpoint.
- **What to use:** Python geographic distance calculations (Haversine formula or `geopy` / `shapely`) running on the route points and timing data from TomTom.
- **Logic:** Walk along each route's polyline segments, summing cumulative distance in miles and cumulative travel time in seconds. Whenever the cumulative distance crosses a multiple of the chosen interval (`10`, `25`, or `50` miles), interpolate the exact checkpoint latitude/longitude along that segment and compute its ETA (`departure time + elapsed travel time`). Always include the origin and destination as checkpoints too.

### Step 6: Fetching Hourly Weather for Checkpoints & Corridor Grid `[Backend]`
- **Description:** Fetch hourly weather forecasts covering both the full trip duration (even beyond 48 hours for long trips) and a 0–48 hour corridor grid for the heatmap.
- **What to use:** Open-Meteo Forecast API using batch coordinate requests, requesting `wind_speed_10m` in `mph`, `rain` and `snowfall` in `inches`, and enough `forecast_days` (up to 7 days) to cover the 4-day departure window plus multi-day travel time.
- **Logic:**
  - **For Checkpoints:** Batch all checkpoint coordinates from the 3 routes into Open-Meteo calls so we fetch forecasts in bulk instead of one by one.
  - **For the Heatmap Grid:** Build a regular latitude/longitude grid across the bounding box/corridor surrounding all 3 routes, and batch-fetch hourly weather for those grid points covering **hours 0 to 48 from the selected departure time**. Cache identical coordinate/hour responses briefly in Django memory to keep Render fast and avoid rate limits.

### Step 7: Matching ETAs & Evaluating Risk + Load Rules `[Backend]`
- **Description:** Evaluate the weather risk at every checkpoint for the exact hour the truck arrives there, and compute combined hourly risk intensity for each heatmap grid point.
- **What to use:** A pure Python risk-scoring service inside Django.
- **Logic:**
  - **Checkpoints:** Match each checkpoint's ETA (including ETAs beyond 48 hours) to the nearest hourly slot in Open-Meteo's forecast. Classify Wind, Rain, and Snow individually into `Low`, `Moderate`, `High`, `Severe`, or `No Travel` using the threshold table. Apply the truck load weight rules on top of Wind (`>=55 mph` is `No Travel` for any load; `45–54 mph` with `>30,000 lb` upgrades to `No Travel`; `35–44 mph` with `>40,000 lb` upgrades to `Severe`). Pick the worst severity among wind, rain, snow, and load rules as the checkpoint's final risk level.
  - **Corridor Grid (0–48h):** For each hour `0` through `48` from departure, compute an overall weather risk intensity score at every grid point combining wind, rain, and snow (including load-adjusted wind thresholds) so the heatmap directly reflects overall travel danger.

### Step 8: Route Summaries, Warning Flag & Recommendation `[Backend]`
- **Description:** Aggregate checkpoint risks into route summaries, select the recommended route, check whether all routes have `No Travel` conditions, and return everything to React.
- **What to use:** Python aggregation logic in Django returning one structured JSON response via Django REST Framework.
- **Logic:** For each route, count the number of `No Travel` checkpoints/miles, `Severe` miles, and `High` miles, and compute the average numeric risk score across checkpoints. Rank the routes in strict priority order:
  1. Fewest `No Travel` checkpoints / miles
  2. Fewest `Severe` miles
  3. Fewest `High` miles
  4. Lowest average risk score
  5. Shortest travel time
  If **all 3 routes** have at least one `No Travel` checkpoint, set an `all_routes_no_travel` warning flag to `true` while still recommending the route with the fewest `No Travel` checkpoints (and lowest remaining risk).

### Step 9: Rendering Routes, Checkpoints, Warning Banner & Summaries `[Frontend]`
- **Description:** Draw all 3 routes and color-coded checkpoints on the interactive map, display route comparison cards, and show the red danger banner when needed.
- **What to use:** MapLibre GL JS (via `maplibre-gl` or `react-map-gl/maplibre`), GeoJSON line/circle layers, MapLibre popups, and React UI components.
- **Logic:** If `all_routes_no_travel` is `true`, render a prominent **red warning banner** at the top of the results alerting the driver that all available routes hit `No Travel` conditions and showing the least dangerous option. Highlight the recommended route with a bold solid line and render the other routes as muted/dashed lines. Color checkpoints by risk level (`Low`, `Moderate`, `High`, `Severe`, `No Travel`) and open a detail popup on click/hover showing ETA, wind, rain, snow, and risk reason. Clicking a route card focuses the map on that route.

### Step 10: Powering the 0–48 Hour WebGL Heatmap & Forecast Slider `[Frontend]`
- **Description:** Display a smooth, blurred weather risk intensity heatmap across the corridor grid and let the user scrub through hours `0` to `48` (from the selected departure time) with a slider.
- **What to use:** MapLibre GL JS native WebGL `heatmap` layer (rendering smoothly from the corridor grid points), a React range slider (`0` to `48`), and an optional Play/Pause button.
- **Logic:** Because the backend already delivered the 0–48 hour corridor grid intensity values in Step 8, moving the slider requires **zero backend API calls**. React selects the grid point intensities for the chosen hour `t` (`departure + t hours`), updates the MapLibre GeoJSON source in memory, and lets WebGL blend and blur the grid points into a smooth heatmap at high frame rates. Display the exact forecast timestamp (`Departure + t hours`) next to the slider so the driver always knows what time they are viewing.
