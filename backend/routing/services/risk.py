"""Weather risk classification, truck load rules, and route recommendation logic."""

RISK_LEVELS = ("Low", "Moderate", "High", "Severe", "No Travel")
RISK_SCORE_MAP = {
    "Low": 1,
    "Moderate": 2,
    "High": 3,
    "Severe": 4,
    "No Travel": 5,
}


def classify_wind_risk(wind_mph, load_weight_lbs):
    """Classify wind risk using speed thresholds and truck load weight overrides.

    Base wind rules: <25 Low, 25-34 Moderate, 35-44 High, 45-54 Severe, >=55 No Travel.
    Load overrides: >=55 mph is No Travel for any load; 45-54 mph with >30,000 lb upgrades
    to No Travel; 35-44 mph with >40,000 lb upgrades to Severe.
    """
    if wind_mph >= 55:
        return "No Travel", f"Wind {wind_mph} mph (>=55 mph No Travel limit)"

    if wind_mph >= 45:
        if load_weight_lbs > 30000:
            return (
                "No Travel",
                f"Wind {wind_mph} mph with {int(load_weight_lbs):,} lb load (>30,000 lb rule)",
            )
        return "Severe", f"Severe wind ({wind_mph} mph)"

    if wind_mph >= 35:
        if load_weight_lbs > 40000:
            return (
                "Severe",
                f"Wind {wind_mph} mph with {int(load_weight_lbs):,} lb load (>40,000 lb rule)",
            )
        return "High", f"High wind ({wind_mph} mph)"

    if wind_mph >= 25:
        return "Moderate", f"Moderate wind ({wind_mph} mph)"

    return "Low", ""


def classify_rain_risk(rain_in):
    """Classify rainfall rate (in/hr): <0.10 Low, 0.10-0.25 Mod, 0.25-0.50 High, 0.50-1.00 Severe, >1.00 No Travel."""
    if rain_in > 1.00:
        return "No Travel", f"Extreme rain ({rain_in} in/hr)"
    if rain_in >= 0.50:
        return "Severe", f"Severe rain ({rain_in} in/hr)"
    if rain_in >= 0.25:
        return "High", f"High rain ({rain_in} in/hr)"
    if rain_in >= 0.10:
        return "Moderate", f"Moderate rain ({rain_in} in/hr)"
    return "Low", ""


def classify_snow_risk(snow_in):
    """Classify snowfall rate (in/hr): <0.5 Low, 0.5-1.0 Mod, 1.0-2.0 High, 2.0-3.0 Severe, >3.0 No Travel."""
    if snow_in > 3.0:
        return "No Travel", f"Extreme snow ({snow_in} in/hr)"
    if snow_in >= 2.0:
        return "Severe", f"Severe snow ({snow_in} in/hr)"
    if snow_in >= 1.0:
        return "High", f"High snow ({snow_in} in/hr)"
    if snow_in >= 0.5:
        return "Moderate", f"Moderate snow ({snow_in} in/hr)"
    return "Low", ""


def evaluate_checkpoint_risk(wind_mph, rain_in, snow_in, load_weight_lbs):
    """Determine final checkpoint risk by taking the highest severity across all hazards."""
    candidates = [
        classify_wind_risk(wind_mph, load_weight_lbs),
        classify_rain_risk(rain_in),
        classify_snow_risk(snow_in),
    ]

    worst_level = "Low"
    worst_score = 1
    reasons = []

    for level, reason in candidates:
        score = RISK_SCORE_MAP[level]
        if score > worst_score:
            worst_score = score
            worst_level = level
        if reason:
            reasons.append(reason)

    return {
        "risk_level": worst_level,
        "risk_score": worst_score,
        "risk_reason": "; ".join(reasons) if reasons else "Clear conditions",
    }


def summarize_and_recommend_routes(routes):
    """Aggregate exact segment-based risk miles per route and pick the safest option.

    Ranks routes strictly by: (1) fewest No Travel checkpoints/miles, (2) fewest Severe
    miles, (3) fewest High miles, (4) lowest average risk score, (5) shortest travel time.
    Sets all_routes_no_travel=True when every available route hits No Travel conditions.
    """
    for route in routes:
        miles_by_level = {level: 0.0 for level in RISK_LEVELS}
        no_travel_checkpoints = 0
        total_score = 0

        for cp in route["checkpoints"]:
            level = cp["risk_level"]
            miles_by_level[level] += cp["segment_miles"]
            total_score += cp["risk_score"]
            if level == "No Travel":
                no_travel_checkpoints += 1

        cp_count = max(len(route["checkpoints"]), 1)
        route["summary"] = {
            "no_travel_checkpoints": no_travel_checkpoints,
            "no_travel_miles": round(miles_by_level["No Travel"], 1),
            "severe_miles": round(miles_by_level["Severe"], 1),
            "high_miles": round(miles_by_level["High"], 1),
            "moderate_miles": round(miles_by_level["Moderate"], 1),
            "low_miles": round(miles_by_level["Low"], 1),
            "average_risk_score": round(total_score / cp_count, 2),
        }

    ranked_routes = sorted(
        routes,
        key=lambda r: (
            r["summary"]["no_travel_checkpoints"],
            r["summary"]["no_travel_miles"],
            r["summary"]["severe_miles"],
            r["summary"]["high_miles"],
            r["summary"]["average_risk_score"],
            r["travel_time_seconds"],
        ),
    )

    all_routes_no_travel = all(
        r["summary"]["no_travel_checkpoints"] > 0 for r in ranked_routes
    )

    best_route = ranked_routes[0]
    best_summary = best_route["summary"]

    for rank, route in enumerate(ranked_routes, start=1):
        route["rank"] = rank
        route["is_recommended"] = rank == 1

    if all_routes_no_travel:
        reason = (
            f"Warning: All routes contain No Travel conditions. {best_route['name']} is "
            f"recommended as the least hazardous option with {best_summary['no_travel_checkpoints']} "
            f"No Travel checkpoint(s) and {best_summary['severe_miles']} Severe miles."
        )
    else:
        reason = (
            f"{best_route['name']} is recommended with {best_summary['no_travel_miles']} "
            f"No Travel miles, {best_summary['severe_miles']} Severe miles, "
            f"{best_summary['high_miles']} High miles, and an average risk score of "
            f"{best_summary['average_risk_score']}."
        )

    return {
        "all_routes_no_travel": all_routes_no_travel,
        "recommended_route_id": best_route["id"],
        "recommendation_reason": reason,
        "routes": ranked_routes,
    }
