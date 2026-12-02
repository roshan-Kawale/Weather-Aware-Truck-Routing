"""Weather fetching (Open-Meteo) and 0-48h corridor heatmap grid generation."""

import math
from datetime import datetime, timedelta, timezone
import requests
from django.core.cache import cache
from .checkpoints import haversine_miles

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
BATCH_CHUNK_SIZE = 100


def _coord_key(lat, lon):
    """Round coordinates to 1 decimal place (~6 miles) for deduplication and caching."""
    return (round(lat, 1), round(lon, 1))


def _sample_route_points(route, max_samples=50):
    """Return evenly spaced (lat, lon) points along a route geometry for corridor checks."""
    coords = route.get("geometry", {}).get("coordinates", [])
    if not coords:
        return [(cp["lat"], cp["lon"]) for cp in route.get("checkpoints", [])]

    step = max(1, len(coords) // max_samples)
    sampled = [(coords[i][1], coords[i][0]) for i in range(0, len(coords), step)]
    last_lon, last_lat = coords[-1]
    if sampled[-1] != (last_lat, last_lon):
        sampled.append((last_lat, last_lon))
    return sampled


def build_corridor_grid(routes, max_points=130):
    """Build contiguous square-like grid cells surrounding each route's corridor.

    Sizes each cell in Mercator-adjusted degrees so grid tiles appear square on the map,
    tags every cell with the route IDs passing within the corridor buffer, and adjusts
    resolution if needed so the grid stays unbroken without leaving empty gaps.
    """
    route_samples = {route["id"]: _sample_route_points(route) for route in routes}
    all_points = [pt for pts in route_samples.values() for pt in pts]
    if not all_points:
        return {"cell_lat_deg": 0.5, "cell_lon_deg": 0.5, "cells": []}

    lats = [p[0] for p in all_points]
    lons = [p[1] for p in all_points]
    avg_lat = (min(lats) + max(lats)) / 2.0
    cos_lat = max(0.25, math.cos(math.radians(avg_lat)))

    raw_lat_span = max(max(lats) - min(lats), 0.3)
    raw_lon_span = max(max(lons) - min(lons), 0.3)
    target_span = max(raw_lon_span, raw_lat_span / cos_lat)

    for steps in (16, 13, 10):
        cell_lon_deg = round(max(0.15, target_span / steps), 4)
        cell_lat_deg = round(cell_lon_deg * cos_lat, 4)

        min_lat = max(-85.0, min(lats) - cell_lat_deg)
        max_lat = min(85.0, max(lats) + cell_lat_deg)
        min_lon = max(-180.0, min(lons) - cell_lon_deg)
        max_lon = min(180.0, max(lons) + cell_lon_deg)

        cell_miles = haversine_miles(avg_lat, 0.0, avg_lat, cell_lon_deg)
        corridor_buffer_miles = max(cell_miles * 1.2, 30.0)

        cells = []
        lat = min_lat + cell_lat_deg / 2.0
        while lat <= max_lat + 1e-6:
            lon = min_lon + cell_lon_deg / 2.0
            while lon <= max_lon + 1e-6:
                matching_routes = [
                    route_id
                    for route_id, pts in route_samples.items()
                    if any(
                        haversine_miles(lat, lon, r_lat, r_lon) <= corridor_buffer_miles
                        for r_lat, r_lon in pts
                    )
                ]
                if matching_routes:
                    cells.append(
                        {
                            "lat": round(lat, 4),
                            "lon": round(lon, 4),
                            "route_ids": matching_routes,
                        }
                    )
                lon += cell_lon_deg
            lat += cell_lat_deg

        if len(cells) <= max_points or steps == 10:
            return {
                "cell_lat_deg": cell_lat_deg,
                "cell_lon_deg": cell_lon_deg,
                "cells": cells,
            }

    return {"cell_lat_deg": 0.5, "cell_lon_deg": 0.5, "cells": []}


def compute_forecast_days(departure_time, max_eta):
    """Calculate how many Open-Meteo forecast days are needed from today through trip end."""
    now_utc = datetime.now(timezone.utc)
    horizon_end = max(max_eta, departure_time + timedelta(hours=48))
    days_ahead = math.ceil((horizon_end - now_utc).total_seconds() / 86400.0) + 1
    return max(3, min(16, days_ahead))


def get_unique_weather_coords(coordinates):
    """Deduplicate raw coordinates at 0.1 degree (~6 mi) and return key/lat/lon items."""
    unique = sorted({_coord_key(lat, lon) for lat, lon in coordinates})
    return [{"key": f"{lat},{lon}", "lat": lat, "lon": lon} for lat, lon in unique]


def parse_client_weather_payload(weather_times, weather_by_key):
    """Convert browser-fetched Open-Meteo arrays into the server's coord-keyed lookup map."""
    weather_by_coord = {}
    if not isinstance(weather_times, list) or not isinstance(weather_by_key, dict):
        return weather_by_coord

    for raw_key, values in weather_by_key.items():
        try:
            lat_str, lon_str = str(raw_key).split(",", 1)
            coord_key = _coord_key(float(lat_str), float(lon_str))
        except (TypeError, ValueError):
            continue

        winds = values.get("wind", [])
        rains = values.get("rain", [])
        snows = values.get("snow", [])

        parsed_series = {}
        for idx, time_str in enumerate(weather_times):
            parsed_series[str(time_str)] = {
                "wind_mph": round(float(winds[idx] or 0.0), 2) if idx < len(winds) else 0.0,
                "rain_in": round(float(rains[idx] or 0.0), 3) if idx < len(rains) else 0.0,
                "snow_in": round(float(snows[idx] or 0.0), 3) if idx < len(snows) else 0.0,
            }
        weather_by_coord[coord_key] = parsed_series

    return weather_by_coord


def fetch_hourly_weather(coordinates, departure_time, max_eta):
    """Batch-fetch hourly wind, rain, and snowfall forecasts from Open-Meteo.

    Deduplicates rounded coordinates, checks Django's cache first, calculates how many
    forecast_days are needed (covering both the 48h heatmap and any checkpoints past 48h),
    and sends chunked batch requests to Open-Meteo in mph and inches/hr.
    """
    forecast_days = compute_forecast_days(departure_time, max_eta)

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


def build_heatmap_corridor(grid_info, weather_by_coord, departure_time):
    """Build 0-48h hourly weather risk intensity arrays for every corridor grid cell.

    Includes cell dimensions and matching route_ids so the frontend can draw grid tiles
    strictly around the currently selected route and scrub 0-48h with zero API calls.
    """
    points_payload = []
    for cell in grid_info.get("cells", []):
        lat = cell["lat"]
        lon = cell["lon"]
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
                "route_ids": cell["route_ids"],
                "intensities": hourly_intensities,
            }
        )

    return {
        "hours": 48,
        "departure_time": departure_time.isoformat(),
        "cell_lat_deg": grid_info.get("cell_lat_deg", 0.5),
        "cell_lon_deg": grid_info.get("cell_lon_deg", 0.5),
        "points": points_payload,
    }
