"""DRF API views for health check, TomTom autocomplete, route prep, and risk scoring."""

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
    compute_forecast_days,
    fetch_hourly_weather,
    get_unique_weather_coords,
    get_weather_at_timestamp,
    parse_client_weather_payload,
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


def _parse_departure_iso(raw_departure):
    """Parse an ISO-8601 departure timestamp into a timezone-aware UTC datetime."""
    if not raw_departure:
        raise ValueError("departure_time is required.")
    try:
        departure_dt = datetime.fromisoformat(str(raw_departure).replace("Z", "+00:00"))
        if departure_dt.tzinfo is None:
            departure_dt = departure_dt.replace(tzinfo=timezone.utc)
        return departure_dt
    except ValueError as exc:
        raise ValueError("departure_time must be a valid ISO-8601 timestamp.") from exc


def _prepare_routes_and_grid(data):
    """Validate trip inputs, fetch TomTom truck routes, sample checkpoints, and build grid."""
    origin = data.get("origin")
    destination = data.get("destination")

    for field_name, obj in (("origin", origin), ("destination", destination)):
        err = _validate_location_object(obj, field_name)
        if err:
            return None, Response({"error": err}, status=status.HTTP_400_BAD_REQUEST)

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
        return None, Response(
            {"error": "Origin and destination must be at least 1 mile apart."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        interval_miles = int(data.get("interval_miles", 25))
    except (TypeError, ValueError):
        interval_miles = -1
    if interval_miles not in (10, 25, 50):
        return None, Response(
            {"error": "interval_miles must be 10, 25, or 50."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        load_weight_lbs = float(data.get("load_weight_lbs", 0))
    except (TypeError, ValueError):
        return None, Response(
            {"error": "load_weight_lbs must be a valid number."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if load_weight_lbs < 0:
        return None, Response(
            {"error": "load_weight_lbs cannot be negative."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        departure_dt = _parse_departure_iso(data.get("departure_time"))
    except ValueError as exc:
        return None, Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    now_utc = datetime.now(timezone.utc)
    if departure_dt < now_utc - timedelta(minutes=15) or departure_dt > now_utc + timedelta(days=4, minutes=15):
        return None, Response(
            {"error": "Departure date/time must be between now and 4 days from today."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        routes = fetch_truck_routes(
            origin_clean, destination_clean, departure_dt, load_weight_lbs
        )
    except ValueError as exc:
        return None, Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except RuntimeError as exc:
        return None, Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
    except requests.RequestException:
        return None, Response(
            {"error": "Unable to reach the routing service right now. Please try again."},
            status=status.HTTP_502_BAD_GATEWAY,
        )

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
            cp["segment_miles"] = round(cp["segment_miles"], 2)
        route.pop("points", None)

    grid_info = build_corridor_grid(routes)
    grid_coords = [(cell["lat"], cell["lon"]) for cell in grid_info["cells"]]
    all_weather_coords = checkpoint_coords + grid_coords

    return {
        "origin": origin_clean,
        "destination": destination_clean,
        "departure_dt": departure_dt,
        "departure_time": departure_dt.isoformat(),
        "load_weight_lbs": load_weight_lbs,
        "interval_miles": interval_miles,
        "max_eta": max_eta,
        "forecast_days": compute_forecast_days(departure_dt, max_eta),
        "all_weather_coords": all_weather_coords,
        "weather_coords": get_unique_weather_coords(all_weather_coords),
        "routes": routes,
        "grid_info": grid_info,
    }, None


def _score_routes_with_weather(prepared, weather_by_coord):
    """Evaluate checkpoint risks, rank routes, and build the 0-48h heatmap response."""
    departure_dt = prepared["departure_dt"]
    load_weight_lbs = prepared["load_weight_lbs"]
    routes = prepared["routes"]

    for route in routes:
        for cp in route["checkpoints"]:
            eta_dt = cp.pop("_eta_dt", None)
            if eta_dt is None:
                eta_dt = _parse_departure_iso(cp.get("eta"))

            wx = get_weather_at_timestamp(weather_by_coord, cp["lat"], cp["lon"], eta_dt)
            risk_info = evaluate_checkpoint_risk(
                wx["wind_mph"], wx["rain_in"], wx["snow_in"], load_weight_lbs
            )
            cp.update(wx)
            cp.update(risk_info)
            cp["segment_miles"] = round(float(cp.get("segment_miles", 0)), 2)

    recommendation_result = summarize_and_recommend_routes(routes)
    heatmap_corridor = build_heatmap_corridor(
        prepared["grid_info"], weather_by_coord, departure_dt
    )

    return Response(
        {
            "origin": prepared["origin"],
            "destination": prepared["destination"],
            "departure_time": prepared["departure_time"],
            "load_weight_lbs": load_weight_lbs,
            "interval_miles": prepared["interval_miles"],
            "all_routes_no_travel": recommendation_result["all_routes_no_travel"],
            "recommended_route_id": recommendation_result["recommended_route_id"],
            "recommendation_reason": recommendation_result["recommendation_reason"],
            "routes": recommendation_result["routes"],
            "heatmap_corridor": heatmap_corridor,
        }
    )


@api_view(["GET", "HEAD"])
def health_check(request):
    """Return a simple ok status so Render health checks and Vercel can verify readiness."""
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
def prepare_routes(request):
    """Fetch TomTom truck routes, sample checkpoints, and return weather coordinates for browser fetch."""
    prepared, error_response = _prepare_routes_and_grid(request.data)
    if error_response is not None:
        return error_response

    for route in prepared["routes"]:
        for cp in route["checkpoints"]:
            cp.pop("_eta_dt", None)

    return Response(
        {
            "origin": prepared["origin"],
            "destination": prepared["destination"],
            "departure_time": prepared["departure_time"],
            "load_weight_lbs": prepared["load_weight_lbs"],
            "interval_miles": prepared["interval_miles"],
            "forecast_days": prepared["forecast_days"],
            "weather_coords": prepared["weather_coords"],
            "routes": prepared["routes"],
            "grid_info": prepared["grid_info"],
        }
    )


@api_view(["POST"])
def evaluate_weather(request):
    """Score prepared routes and corridor grid using browser-fetched Open-Meteo weather data."""
    data = request.data
    try:
        departure_dt = _parse_departure_iso(data.get("departure_time"))
        load_weight_lbs = float(data.get("load_weight_lbs", 0))
        interval_miles = int(data.get("interval_miles", 25))
    except (TypeError, ValueError) as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    routes = data.get("routes")
    grid_info = data.get("grid_info")
    if not isinstance(routes, list) or not isinstance(grid_info, dict):
        return Response(
            {"error": "Prepared routes and grid_info are required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    weather_by_coord = parse_client_weather_payload(
        data.get("weather_times", []), data.get("weather_by_key", {})
    )

    prepared = {
        "origin": data.get("origin"),
        "destination": data.get("destination"),
        "departure_dt": departure_dt,
        "departure_time": departure_dt.isoformat(),
        "load_weight_lbs": load_weight_lbs,
        "interval_miles": interval_miles,
        "routes": routes,
        "grid_info": grid_info,
    }
    return _score_routes_with_weather(prepared, weather_by_coord)


@api_view(["POST"])
def analyze_routes(request):
    """Single-call endpoint that runs routing and server-side Open-Meteo scoring end to end."""
    prepared, error_response = _prepare_routes_and_grid(request.data)
    if error_response is not None:
        return error_response

    try:
        weather_by_coord = fetch_hourly_weather(
            prepared["all_weather_coords"],
            prepared["departure_dt"],
            prepared["max_eta"],
        )
    except requests.RequestException:
        return Response(
            {"error": "Weather forecast service is temporarily unavailable. Please try again."},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    return _score_routes_with_weather(prepared, weather_by_coord)
