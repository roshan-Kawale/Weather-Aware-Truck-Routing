"""DRF API views for health check, US address autocomplete, and route risk analysis."""

from datetime import datetime, timedelta, timezone
import requests
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .services.checkpoints import haversine_miles, sample_route_checkpoints
from .services.geocoding import search_addresses
from .services.risk import evaluate_checkpoint_risk, summarize_and_recommend_routes
from .services.tomtom import fetch_truck_routes
from .services.weather import (
    build_corridor_grid,
    build_heatmap_corridor,
    fetch_hourly_weather,
    get_weather_at_timestamp,
)


def _validate_location_object(value, field_name):
    """Validate that an autocomplete location object contains label, lat, and lon."""
    if not isinstance(value, dict):
        return f"{field_name} must be selected from the address autocomplete dropdown."

    try:
        lat = float(value["lat"])
        lon = float(value["lon"])
    except (KeyError, TypeError, ValueError):
        return f"{field_name} is missing valid autocomplete coordinates."

    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        return f"{field_name} coordinates are out of valid geographic bounds."

    return None


@api_view(["GET"])
def health_check(request):
    """Return a simple ok status so Render and Vercel can check backend readiness."""
    return Response({"status": "ok"})


@api_view(["GET"])
def geocode_addresses(request):
    """Proxy worldwide address autocomplete queries to TomTom Search API."""
    query = request.query_params.get("q", "").strip()
    if len(query) < 3:
        return Response({"results": []})

    try:
        results = search_addresses(query)
        return Response({"results": results})
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except RuntimeError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
    except requests.RequestException:
        return Response(
            {"error": "Address lookup service is temporarily unavailable. Please try again."},
            status=status.HTTP_502_BAD_GATEWAY,
        )


@api_view(["POST"])
def analyze_routes(request):
    """Analyze up to 3 truck routes with ETA weather risk, load rules, and 0-48h heatmap.

    Expects verified autocomplete origin/destination objects, departure_time within today
    to +4 days, load_weight_lbs >= 0, and interval_miles in {10, 25, 50}.
    """
    data = request.data
    origin = data.get("origin")
    destination = data.get("destination")

    for field_name, obj in (("origin", origin), ("destination", destination)):
        err = _validate_location_object(obj, field_name)
        if err:
            return Response({"error": err}, status=status.HTTP_400_BAD_REQUEST)

    origin_clean = {
        "label": str(origin.get("label", "")).strip(),
        "lat": float(origin["lat"]),
        "lon": float(origin["lon"]),
    }
    destination_clean = {
        "label": str(destination.get("label", "")).strip(),
        "lat": float(destination["lat"]),
        "lon": float(destination["lon"]),
    }

    if (
        haversine_miles(
            origin_clean["lat"],
            origin_clean["lon"],
            destination_clean["lat"],
            destination_clean["lon"],
        )
        < 1.0
    ):
        return Response(
            {"error": "Origin and destination must be at least 1 mile apart."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        interval_miles = int(data.get("interval_miles", 25))
    except (TypeError, ValueError):
        interval_miles = -1
    if interval_miles not in (10, 25, 50):
        return Response(
            {"error": "interval_miles must be 10, 25, or 50."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        load_weight_lbs = float(data.get("load_weight_lbs", 0))
    except (TypeError, ValueError):
        return Response(
            {"error": "load_weight_lbs must be a valid number."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if load_weight_lbs < 0:
        return Response(
            {"error": "load_weight_lbs cannot be negative."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    raw_departure = data.get("departure_time")
    if not raw_departure:
        return Response(
            {"error": "departure_time is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    try:
        departure_dt = datetime.fromisoformat(str(raw_departure).replace("Z", "+00:00"))
        if departure_dt.tzinfo is None:
            departure_dt = departure_dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return Response(
            {"error": "departure_time must be a valid ISO-8601 timestamp."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    now_utc = datetime.now(timezone.utc)
    if departure_dt < now_utc - timedelta(minutes=15) or departure_dt > now_utc + timedelta(days=4, minutes=15):
        return Response(
            {"error": "Departure date/time must be between now and 4 days from today."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        routes = fetch_truck_routes(
            origin_clean, destination_clean, departure_dt, load_weight_lbs
        )
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except RuntimeError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
    except requests.RequestException:
        return Response(
            {"error": "Unable to reach the routing service right now. Please try again."},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    # Sample checkpoints and track the latest arrival ETA across all routes.
    max_eta = departure_dt
    checkpoint_coords = []
    for route in routes:
        checkpoints = sample_route_checkpoints(
            route["points"],
            route["total_miles"],
            route["travel_time_seconds"],
            departure_dt,
            interval_miles,
        )
        route["checkpoints"] = checkpoints
        for cp in checkpoints:
            checkpoint_coords.append((cp["lat"], cp["lon"]))
            if cp["_eta_dt"] > max_eta:
                max_eta = cp["_eta_dt"]
        # Remove raw internal points list before returning JSON response.
        route.pop("points", None)

    grid_info = build_corridor_grid(routes)
    grid_coords = [(cell["lat"], cell["lon"]) for cell in grid_info["cells"]]
    all_weather_coords = checkpoint_coords + grid_coords

    try:
        weather_by_coord = fetch_hourly_weather(
            all_weather_coords, departure_dt, max_eta
        )
    except requests.RequestException:
        return Response(
            {"error": "Weather forecast service is temporarily unavailable. Please try again."},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    # Evaluate weather + load risk at every checkpoint's exact ETA.
    for route in routes:
        for cp in route["checkpoints"]:
            eta_dt = cp.pop("_eta_dt")
            wx = get_weather_at_timestamp(weather_by_coord, cp["lat"], cp["lon"], eta_dt)
            risk_info = evaluate_checkpoint_risk(
                wx["wind_mph"], wx["rain_in"], wx["snow_in"], load_weight_lbs
            )
            cp.update(wx)
            cp.update(risk_info)
            cp["segment_miles"] = round(cp["segment_miles"], 2)

    recommendation_result = summarize_and_recommend_routes(routes)
    heatmap_corridor = build_heatmap_corridor(grid_info, weather_by_coord, departure_dt)

    return Response(
        {
            "origin": origin_clean,
            "destination": destination_clean,
            "departure_time": departure_dt.isoformat(),
            "load_weight_lbs": load_weight_lbs,
            "interval_miles": interval_miles,
            "all_routes_no_travel": recommendation_result["all_routes_no_travel"],
            "recommended_route_id": recommendation_result["recommended_route_id"],
            "recommendation_reason": recommendation_result["recommendation_reason"],
            "routes": recommendation_result["routes"],
            "heatmap_corridor": heatmap_corridor,
        }
    )
