# Weather-Aware Truck Routing — Detailed Frontend Flow (React + MapLibre GL JS)

This document breaks down the **React + MapLibre GL JS** frontend architecture (hosted on **Vercel**): the backend APIs it talks to, the UI components and state flow, and the step-by-step logic for keeping the map and 0–48 hour heatmap smooth.

---

## 1. Backend APIs Called by the Frontend

- **`GET /api/health/`** (Optional wake-up ping on page load so Render's backend wakes up before the user submits).
- **`GET /api/geocode/?q=<search_text>`** (Powers the mandatory Origin & Destination autocomplete dropdowns).
- **`POST /api/analyze-routes/`** (Sends validated trip parameters and receives the 3 routes, checkpoints, warning flag, recommendation, and 0–48h corridor heatmap data).

Base API URL is read from a Vercel environment variable (`VITE_API_BASE_URL` or `REACT_APP_API_BASE_URL`) so local development and production stay cleanly separated.

---

## 2. Step-by-Step Frontend Flow

### Step 1: Initial Page Load & Backend Wake-Up `[App Init]`
- **Description:** Load the split-screen interface (left control/results sidebar + right full-height MapLibre map) and quietly warm up the Render backend.
- **What to use:** React `useEffect` on mount, MapLibre GL JS initialized once with a clean free vector/raster base style (e.g., Carto Positron / Dark Matter or OpenFreeMap).
- **Logic:** Fire a lightweight background `GET /api/health/` request on load so Render spins up while the driver is typing their route. Render an empty default map view (e.g., centered on the US) so the screen feels responsive immediately.

### Step 2: Mandatory Address Autocomplete (Origin & Destination) `[Form Input]`
- **Description:** Both Origin and Destination fields act as strict search-and-select inputs—the user can only pick verified locations from the dropdown.
- **What to use:** Controlled text inputs, a `350 ms` debounce timer, `AbortController` to cancel stale requests, and `GET /api/geocode/?q=...`.
- **Logic:**
  - When the user types at least 3 characters, wait `350 ms` after their last keystroke, cancel any older pending autocomplete request, and fetch matching places (`label`, `lat`, `lon`).
  - Clicking a dropdown item locks in that selection (`{ label, lat, lon }`) and shows a small verified checkmark/badge.
  - If the user edits the text afterward without clicking a new dropdown item, immediately clear the stored `lat`/`lon` so unverified text can never be submitted.
  - Also provide a quick "Swap Origin & Destination" button that swaps both selected location objects cleanly.

### Step 3: Departure Window, Load Weight & Interval Validation `[Form Input]`
- **Description:** Collect the departure date/time, load weight in pounds, and checkpoint sampling interval (`10`, `25`, or `50` miles), with real-time validation.
- **What to use:** Date-time picker with `min`/`max` attributes, numeric input for weight, segmented toggle buttons for `10 / 25 / 50` miles, and React validation state.
- **Logic:**
  - Set the departure input's `min` to the current date/time and `max` to **+4 days from today**, rejecting out-of-range dates with a clear inline error.
  - Require `load_weight_lbs` to be a valid number `>= 0`.
  - Keep the "Analyze Routes" submit button disabled until **both** Origin and Destination have valid autocomplete coordinates, the departure time is within the 4-day window, and load weight is valid.

### Step 4: Submitting the Trip & Handling Loading / Error States `[API Call]`
- **Description:** Send the verified trip request to `POST /api/analyze-routes/` and keep the UI clear while waiting for TomTom and Open-Meteo data.
- **What to use:** Fetch/Axios `POST` request, loading spinner/progress message (e.g., *"Calculating truck routes & hourly weather checkpoints..."*), and an error alert banner.
- **Logic:**
  - Disable duplicate submissions while a request is in flight.
  - If Render is waking up or the backend returns a validation/provider error (`400`, `502`, `503`), show a clear human-readable error message with a "Retry" option without wiping out the user's form inputs.

### Step 5: Rendering the Red "No Travel" Warning Banner & Route Summary Cards `[Results UI]`
- **Description:** Display the recommendation summary, optional red danger banner, and clickable comparison cards for all returned routes.
- **What to use:** React summary cards inside the scrollable left sidebar.
- **Logic:**
  - If `all_routes_no_travel` is `true`, render a high-visibility **red warning banner** at the top stating that **all routes encounter No Travel conditions**, and highlight the option with the fewest `No Travel` checkpoints as the least dangerous route.
  - Render one card per route showing:
    - Route rank / **"Recommended"** badge (plus the backend's short explanation text)
    - Total travel time and total distance (miles)
    - Breakdown of `No Travel` checkpoints/miles, `Severe` miles, `High` miles, and Average Risk Score
  - Clicking a card sets it as the `activeRouteId`, focuses that route on the map, and brings its line and checkpoints to the front.

### Step 6: Drawing Routes & Risk-Colored Checkpoints on MapLibre `[Map Layers]`
- **Description:** Render all 3 route lines and every sampled checkpoint on the MapLibre map, with clear visual hierarchy.
- **What to use:** MapLibre GL JS GeoJSON sources and `line` / `circle` layers, plus `fitBounds` camera control.
- **Logic:**
  - Put all route geometries into a GeoJSON `FeatureCollection` and style them dynamically using MapLibre data-driven styling:
    - Recommended / active route: thick, solid, high-contrast line drawn on top.
    - Non-selected alternative routes: thinner, muted or dashed lines underneath.
  - Put checkpoints (for the active route—or all routes with active route emphasized) into a GeoJSON point layer colored strictly by risk level:
    - `Low` → Green
    - `Moderate` → Yellow / Amber
    - `High` → Orange
    - `Severe` → Red
    - `No Travel` → Dark Crimson / Black outline
  - As soon as results arrive, smoothly animate the map camera (`fitBounds` with padding for the sidebar) so all 3 routes fit nicely on screen.

### Step 7: Interactive Checkpoint Popups & Risk Legend `[Map Interaction]`
- **Description:** Let the driver inspect any checkpoint on the map to see exact arrival time and weather numbers, and provide a clear map legend.
- **What to use:** MapLibre hover/click event handlers, MapLibre `Popup` (or a pinned React detail card), and a compact floating legend box.
- **Logic:**
  - Hovering or clicking a checkpoint marker opens a clean popup showing:
    - Mile marker (e.g., `Mile 150`)
    - Exact arrival date/time (`ETA`)
    - Wind speed (`mph`), Rain (`in/hr`), Snow (`in/hr`)
    - Final Risk badge and load-rule trigger note (if a heavy load upgraded the risk)
  - Keep a small, non-intrusive legend in a map corner explaining the 5 checkpoint colors and the heatmap intensity scale.

### Step 8: Rendering the Smooth WebGL Corridor Heatmap & 0–48h Forecast Slider `[Heatmap & Animation]`
- **Description:** Display the smooth, blurred weather risk intensity heatmap across the trip corridor and let the driver scrub smoothly across **0 to 48 hours** from the selected departure time.
- **What to use:** MapLibre GL JS native WebGL `heatmap` layer, a floating bottom/top control bar with a `0–48` range slider, a Play/Pause toggle button, and a Heatmap On/Off toggle.
- **Logic:**
  - **Zero Network Calls on Scrub:** All 48 hours of corridor grid intensity values are already stored in React state from Step 4.
  - Maintain a `forecastHourOffset` state (`0` to `48`, defaulting to `0`).
  - Whenever `forecastHourOffset` changes (via dragging the slider or Play animation timer), build/memoize the GeoJSON `FeatureCollection` for that hour's grid points (`weight = intensity[hour]`) and update only the heatmap GeoJSON source via `setData`—never destroying or recreating the MapLibre map or layers.
  - Configure the MapLibre `heatmap` layer with appropriate radius, blur/intensity, and a green → yellow → orange → red color ramp **placed beneath the route lines and checkpoint dots** so roads and pins stay sharp and readable.
  - Display the exact forecast clock time (`selected departure time + forecastHourOffset hours`) beside the slider so the driver always knows which hour they are inspecting.

### Step 9: Responsive Layout & Deployment Polish `[Vercel Readiness]`
- **Description:** Ensure the interface works smoothly on desktop and smaller laptop/tablet screens without layout shift or map resize glitches.
- **What to use:** CSS Flexbox/Grid responsive layout, `map.resize()` on container layout changes, and Vercel SPA configuration.
- **Logic:**
  - Keep the map container full-bleed on desktop with a clean collapsible or stacked sidebar on narrower viewports.
  - Trigger MapLibre `resize()` if the sidebar toggles open/closed so the WebGL canvas never stretches or clips.
  - Keep all API keys off the frontend (only the public `VITE_API_BASE_URL` pointing to Render lives in Vercel environment variables; TomTom stays strictly on Django).
