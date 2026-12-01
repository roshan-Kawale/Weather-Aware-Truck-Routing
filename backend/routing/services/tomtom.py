"""TomTom Routing API client for generating alternative truck routes."""

import requests
from datetime import datetime, timedelta, timezone
from django.conf import settings

TOMTOM_ROUTE_URL = "https://api.tomtom.com/routing/1/calculateRoute"
METERS_PER_MILE = 1609.344
LBS_TO_KG = 0.453592


def fetch_truck_routes(origin, destination, departure_time, load_weight_lbs):
    """Fetch up to 3 truck-friendly routes between origin and destination using TomTom.

    Calls TomTom Calculate Route API with travelMode=truck, maxAlternatives=2 (returning
    1 primary + up to 2 alternatives), departAt in ISO format, and vehicleWeight
    converted from pounds to kilograms. Returns a list of normalized route dictionaries
    with GeoJSON [lon, lat] geometry for MapLibre and (lat, lon) points for sampling.
    """
    if not settings.TOMTOM_API_KEY:
        raise ValueError("TOMTOM_API_KEY is not configured in the backend environment.")

    locations = f"{origin['lat']},{origin['lon']}:{destination['lat']},{destination['lon']}"
    url = f"{TOMTOM_ROUTE_URL}/{locations}/json"

    now_utc = datetime.now(timezone.utc)
    tomtom_depart_at = (
        "now"
        if departure_time <= now_utc + timedelta(minutes=1)
        else departure_time.isoformat()
    )

    params = {
        "key": settings.TOMTOM_API_KEY,
        "travelMode": "truck",
        "maxAlternatives": 2,
        "departAt": tomtom_depart_at,
        "routeRepresentation": "polyline",
        "computeTravelTimeFor": "all",
        "traffic": "true",
    }

    weight_kg = round(load_weight_lbs * LBS_TO_KG)
    if weight_kg > 0:
        params["vehicleWeight"] = weight_kg

    response = requests.get(url, params=params, timeout=20)
    if not response.ok:
        error_code = ""
        error_message = ""
        try:
            detail = response.json().get("detailedError", {})
            error_code = str(detail.get("code", ""))
            error_message = str(detail.get("message", ""))
        except ValueError:
            pass

        if response.status_code in (401, 403):
            raise RuntimeError(
                "Routing service authentication failed. Check TOMTOM_API_KEY."
            )
        if response.status_code == 429:
            raise RuntimeError(
                "Routing service rate limit reached. Please try again shortly."
            )
        if error_code in ("NO_ROUTE_FOUND", "MAP_MATCHING_FAILURE") or response.status_code == 400:
            raise ValueError(
                "No drivable truck route was found between these locations. "
                "Please make sure both places are connected by road."
            )
        raise RuntimeError(
            error_message or f"TomTom routing failed with status {response.status_code}."
        )

    payload = response.json()

    raw_routes = payload.get("routes", [])
    if not raw_routes:
        raise ValueError("TomTom did not return any truck routes for these locations.")

    parsed_routes = []
    for index, route in enumerate(raw_routes[:3]):
        summary = route.get("summary", {})
        legs = route.get("legs", [])

        # Combine all leg points sequentially so multi-point geometry is preserved.
        points = []
        for leg in legs:
            for pt in leg.get("points", []):
                points.append((float(pt["latitude"]), float(pt["longitude"])))

        if len(points) < 2:
            continue

        total_miles = round(summary.get("lengthInMeters", 0) / METERS_PER_MILE, 2)
        total_seconds = int(summary.get("travelTimeInSeconds", 0))

        parsed_routes.append(
            {
                "id": f"route_{index + 1}",
                "name": f"Route {index + 1}",
                "total_miles": total_miles,
                "travel_time_seconds": total_seconds,
                "travel_time_minutes": round(total_seconds / 60),
                "points": points,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[lon, lat] for lat, lon in points],
                },
            }
        )

    if not parsed_routes:
        raise ValueError("TomTom routes did not contain valid geometry points.")

    return parsed_routes
