"""Weather fetching (Open-Meteo) and 0-48h corridor heatmap grid generation."""

import math
from datetime import datetime, timedelta, timezone
import requests
from django.core.cache import cache
from .checkpoints import haversine_miles

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
BATCH_CHUNK_SIZE = 50


def _coord_key(lat, lon):
    """Round coordinates to 2 decimal places (~0.7 miles) for deduplication and caching."""
    return (round(lat, 2), round(lon, 2))


def build_corridor_grid(routes, max_points=80):
    """Create a grid of lat/lon points around the trip corridor for the 0-48h heatmap.

    Builds a padded bounding box around all route checkpoints, lays down an evenly spaced
    grid, and keeps points within a corridor buffer of any route so the heatmap covers
    only relevant travel space without wasting Open-Meteo calls.
    """
    reference_points = []
    for route in routes:
        for cp in route["checkpoints"]:
            reference_points.append((cp["lat"], cp["lon"]))

    if not reference_points:
        return []

    lats = [p[0] for p in reference_points]
    lons = [p[1] for p in reference_points]

    # ~35 miles of padding around the combined routes.
    pad_deg = 0.5
    min_lat, max_lat = max(-85.0, min(lats) - pad_deg), min(85.0, max(lats) + pad_deg)
    min_lon, max_lon = max(-180.0, min(lons) - pad_deg), min(180.0, max(lons) + pad_deg)

    lat_span = max(max_lat - min_lat, 0.2)
    lon_span = max(max_lon - min_lon, 0.2)

    # Start with a balanced grid resolution and keep points near the routes.
    steps = 12
    corridor_radius_miles = max(45.0, min(140.0, haversine_miles(min_lat, min_lon, max_lat, max_lon) * 0.15))

    grid_points = []
    for i in range(steps):
        lat = min_lat + (lat_span * i / max(steps - 1, 1))
        for j in range(steps):
            lon = min_lon + (lon_span * j / max(steps - 1, 1))
            # Keep grid point if it sits close enough to at least one route checkpoint.
            if any(
                haversine_miles(lat, lon, r_lat, r_lon) <= corridor_radius_miles
                for r_lat, r_lon in reference_points
            ):
                grid_points.append((round(lat, 4), round(lon, 4)))

    # If the grid exceeds max_points, evenly downsample to stay fast on Render.
    if len(grid_points) > max_points:
        step = len(grid_points) / max_points
        grid_points = [grid_points[int(i * step)] for i in range(max_points)]

    return grid_points


def fetch_hourly_weather(coordinates, departure_time, max_eta):
    """Batch-fetch hourly wind, rain, and snowfall forecasts from Open-Meteo.

    Deduplicates rounded coordinates, checks Django's cache first, calculates how many
    forecast_days are needed (covering both the 48h heatmap and any checkpoints past 48h),
    and sends chunked batch requests to Open-Meteo in mph and inches/hr.
    """
    now_utc = datetime.now(timezone.utc)
    horizon_end = max(max_eta, departure_time + timedelta(hours=48))
    days_ahead = math.ceil((horizon_end - now_utc).total_seconds() / 86400.0) + 1
    forecast_days = max(3, min(16, days_ahead))

    unique_coords = list({_coord_key(lat, lon) for lat, lon in coordinates})
    weather_by_coord = {}
    missing_coords = []

    for key in unique_coords:
        cache_key = f"open_meteo:{key[0]}:{key[1]}:{forecast_days}"
        cached = cache.get(cache_key)
        if cached is not None:
            weather_by_coord[key] = cached
        else:
            missing_coords.append(key)

    for start in range(0, len(missing_coords), BATCH_CHUNK_SIZE):
        chunk = missing_coords[start : start + BATCH_CHUNK_SIZE]
        params = {
            "latitude": ",".join(str(c[0]) for c in chunk),
            "longitude": ",".join(str(c[1]) for c in chunk),
            "hourly": "wind_speed_10m,rain,snowfall",
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "timezone": "UTC",
            "forecast_days": forecast_days,
        }

        response = requests.get(OPEN_METEO_URL, params=params, timeout=20)
        response.raise_for_status()
        raw_data = response.json()

        # Open-Meteo returns a single dict for 1 coordinate, or a list of dicts for >1.
        entries = raw_data if isinstance(raw_data, list) else [raw_data]

        for coord_key, entry in zip(chunk, entries):
            hourly = entry.get("hourly", {})
            times = hourly.get("time", [])
            winds = hourly.get("wind_speed_10m", [])
            rains = hourly.get("rain", [])
            snows = hourly.get("snowfall", [])

            parsed_series = {}
            for idx, time_str in enumerate(times):
                parsed_series[time_str] = {
                    "wind_mph": round(float(winds[idx] or 0.0), 2),
                    "rain_in": round(float(rains[idx] or 0.0), 3),
                    "snow_in": round(float(snows[idx] or 0.0), 3),
                }

            weather_by_coord[coord_key] = parsed_series
            cache_key = f"open_meteo:{coord_key[0]}:{coord_key[1]}:{forecast_days}"
            cache.set(cache_key, parsed_series, timeout=900)

    return weather_by_coord


def get_weather_at_timestamp(weather_by_coord, lat, lon, target_dt):
    """Look up weather conditions for a coordinate at the nearest UTC hour to target_dt."""
    target_utc = target_dt.astimezone(timezone.utc)
    # Round to nearest hour for accurate arrival-hour matching.
    if target_utc.minute >= 30:
        target_utc = target_utc + timedelta(hours=1)
    hour_key = target_utc.strftime("%Y-%m-%dT%H:00")

    series = weather_by_coord.get(_coord_key(lat, lon), {})
    if hour_key in series:
        return series[hour_key]

    # Fallback to earliest/latest available hour if timestamp sits at forecast edge.
    if series:
        closest_key = min(series.keys(), key=lambda k: abs(datetime.fromisoformat(k).replace(tzinfo=timezone.utc) - target_utc))
        return series[closest_key]

    return {"wind_mph": 0.0, "rain_in": 0.0, "snow_in": 0.0}


def calculate_continuous_intensity(wind_mph, rain_in, snow_in):
    """Compute a continuous 0.0-1.0 weather risk intensity from raw wind, rain, and snow.

    Normalizes each raw measurement against its No Travel threshold (55 mph wind,
    1.00 in/hr rain, 3.00 in/hr snow) and blends the primary and secondary hazards so
    the MapLibre WebGL heatmap scales smoothly without sudden jumps.
    """
    ratios = sorted(
        [
            min(max(wind_mph, 0.0) / 55.0, 1.0),
            min(max(rain_in, 0.0) / 1.0, 1.0),
            min(max(snow_in, 0.0) / 3.0, 1.0),
        ],
        reverse=True,
    )
    combined = ratios[0] + 0.15 * ratios[1]
    return round(min(1.0, max(0.0, combined)), 3)


def build_heatmap_corridor(grid_points, weather_by_coord, departure_time):
    """Build 0-48h hourly weather risk intensity arrays for every corridor grid point.

    Starts strictly at the user's selected departure_time (hour 0) through hour 48 so
    the frontend forecast slider can scrub smoothly with zero extra API calls.
    """
    points_payload = []
    for lat, lon in grid_points:
        hourly_intensities = []
        for hour_offset in range(49):
            target_dt = departure_time + timedelta(hours=hour_offset)
            wx = get_weather_at_timestamp(weather_by_coord, lat, lon, target_dt)
            intensity = calculate_continuous_intensity(
                wx["wind_mph"], wx["rain_in"], wx["snow_in"]
            )
            hourly_intensities.append(intensity)

        points_payload.append(
            {
                "lat": lat,
                "lon": lon,
                "intensities": hourly_intensities,
            }
        )

    return {
        "hours": 48,
        "departure_time": departure_time.isoformat(),
        "points": points_payload,
    }
