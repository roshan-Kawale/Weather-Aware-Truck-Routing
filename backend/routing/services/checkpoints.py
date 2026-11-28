"""Checkpoint sampling and arrival time (ETA) calculations along a route."""

import math
from datetime import timedelta

EARTH_RADIUS_MILES = 3958.8


def haversine_miles(lat1, lon1, lat2, lon2):
    """Calculate the great-circle distance in miles between two lat/lon points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    )
    return 2 * EARTH_RADIUS_MILES * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def assign_segment_miles(checkpoints, total_miles):
    """Assign midpoint-to-midpoint segment miles so checkpoint miles sum to total_miles.

    Each checkpoint represents the road slice extending halfway to its previous neighbor
    and halfway to its next neighbor. Start and destination checkpoints cover half-slices
    at the route ends so Low + Moderate + High + Severe + No Travel equals total_miles.
    """
    count = len(checkpoints)
    if count == 0:
        return
    if count == 1:
        checkpoints[0]["segment_miles"] = round(total_miles, 2)
        return

    for idx, cp in enumerate(checkpoints):
        if idx == 0:
            span = (checkpoints[1]["mile"] - cp["mile"]) / 2.0
        elif idx == count - 1:
            span = (cp["mile"] - checkpoints[idx - 1]["mile"]) / 2.0
        else:
            span = (checkpoints[idx + 1]["mile"] - checkpoints[idx - 1]["mile"]) / 2.0

        cp["segment_miles"] = round(max(0.0, span), 4)


def sample_route_checkpoints(
    route_points, total_miles, total_seconds, departure_time, interval_miles
):
    """Sample checkpoints at mile 0, every interval_miles, and the destination.

    Walks along the route polyline summing Haversine segment lengths, scales elapsed time
    proportionally to TomTom's total duration, linearly interpolates exact coordinates at
    each interval multiple, computes each checkpoint's ETA, and assigns segment_miles.
    """
    segment_distances = []
    raw_total_miles = 0.0
    for i in range(len(route_points) - 1):
        lat1, lon1 = route_points[i]
        lat2, lon2 = route_points[i + 1]
        dist = haversine_miles(lat1, lon1, lat2, lon2)
        segment_distances.append(dist)
        raw_total_miles += dist

    # Scale Haversine polyline length to match TomTom's official route distance.
    effective_total_miles = total_miles if total_miles > 0 else raw_total_miles
    distance_scale = (
        effective_total_miles / raw_total_miles if raw_total_miles > 0 else 1.0
    )

    checkpoints = [
        {
            "index": 0,
            "mile": 0.0,
            "lat": round(route_points[0][0], 5),
            "lon": round(route_points[0][1], 5),
            "eta": departure_time.isoformat(),
            "_eta_dt": departure_time,
        }
    ]

    cumulative_miles = 0.0
    next_target_mile = float(interval_miles)

    for i, raw_seg_dist in enumerate(segment_distances):
        seg_miles = raw_seg_dist * distance_scale
        if seg_miles <= 0:
            continue

        lat1, lon1 = route_points[i]
        lat2, lon2 = route_points[i + 1]
        seg_start_miles = cumulative_miles
        seg_end_miles = cumulative_miles + seg_miles

        while next_target_mile < effective_total_miles - 0.5 and next_target_mile <= seg_end_miles:
            fraction = (next_target_mile - seg_start_miles) / seg_miles
            interp_lat = lat1 + fraction * (lat2 - lat1)
            interp_lon = lon1 + fraction * (lon2 - lon1)

            time_fraction = (
                next_target_mile / effective_total_miles
                if effective_total_miles > 0
                else 0.0
            )
            eta_dt = departure_time + timedelta(seconds=total_seconds * time_fraction)

            checkpoints.append(
                {
                    "index": len(checkpoints),
                    "mile": round(next_target_mile, 2),
                    "lat": round(interp_lat, 5),
                    "lon": round(interp_lon, 5),
                    "eta": eta_dt.isoformat(),
                    "_eta_dt": eta_dt,
                }
            )
            next_target_mile += interval_miles

        cumulative_miles = seg_end_miles

    # Always include the final destination point as the last checkpoint.
    final_eta_dt = departure_time + timedelta(seconds=total_seconds)
    end_lat, end_lon = route_points[-1]
    checkpoints.append(
        {
            "index": len(checkpoints),
            "mile": round(effective_total_miles, 2),
            "lat": round(end_lat, 5),
            "lon": round(end_lon, 5),
            "eta": final_eta_dt.isoformat(),
            "_eta_dt": final_eta_dt,
        }
    )

    assign_segment_miles(checkpoints, effective_total_miles)
    return checkpoints
