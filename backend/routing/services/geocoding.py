"""Geocoding service using Nominatim (OpenStreetMap) for US address autocomplete."""

import requests
from django.conf import settings
from django.core.cache import cache

NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"


def search_us_addresses(query):
    """Search US addresses via Nominatim and return simplified label/coordinate choices.

    Checks Django's in-memory cache first to avoid duplicate requests, restricts results
    to the United States (countrycodes=us), and sends a custom User-Agent header as
    required by Nominatim's usage policy.
    """
    cleaned_query = query.strip()
    if len(cleaned_query) < 3:
        return []

    cache_key = f"nominatim_us:{cleaned_query.lower()}"
    cached_results = cache.get(cache_key)
    if cached_results is not None:
        return cached_results

    headers = {
        "User-Agent": settings.NOMINATIM_USER_AGENT,
        "Accept": "application/json",
    }
    params = {
        "q": cleaned_query,
        "format": "jsonv2",
        "countrycodes": "us",
        "addressdetails": 1,
        "limit": 6,
    }

    response = requests.get(
        NOMINATIM_SEARCH_URL, params=params, headers=headers, timeout=10
    )
    response.raise_for_status()

    results = []
    for item in response.json():
        results.append(
            {
                "label": item.get("display_name", ""),
                "lat": round(float(item["lat"]), 6),
                "lon": round(float(item["lon"]), 6),
            }
        )

    cache.set(cache_key, results, timeout=600)
    return results
