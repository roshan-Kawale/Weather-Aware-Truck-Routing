"""Geocoding service using TomTom Search API for worldwide address autocomplete."""

from urllib.parse import quote
import requests
from django.conf import settings
from django.core.cache import cache

TOMTOM_SEARCH_URL = "https://api.tomtom.com/search/2/search"


def search_addresses(query):
    """Search worldwide addresses via TomTom Search API (typeahead) and return label/coords.

    Checks Django's in-memory cache first, restricts results to geographic places, street
    addresses, and streets (idxSet=Geo,PAD,Addr,Str), deduplicates identical coordinates,
    and returns clean {label, lat, lon} choices without exposing the API key on errors.
    """
    cleaned_query = query.strip()
    if len(cleaned_query) < 3:
        return []

    if not settings.TOMTOM_API_KEY:
        raise ValueError("TOMTOM_API_KEY is not configured in the backend environment.")

    cache_key = f"tomtom_search:{cleaned_query.lower()}"
    cached_results = cache.get(cache_key)
    if cached_results is not None:
        return cached_results

    encoded_query = quote(cleaned_query, safe="")
    url = f"{TOMTOM_SEARCH_URL}/{encoded_query}.json"
    params = {
        "key": settings.TOMTOM_API_KEY,
        "typeahead": "true",
        "limit": 6,
        "idxSet": "Geo,PAD,Addr,Str",
    }

    response = requests.get(url, params=params, timeout=10)
    if not response.ok:
        if response.status_code in (401, 403):
            raise RuntimeError(
                "Address search authentication failed. Check TOMTOM_API_KEY."
            )
        if response.status_code == 429:
            raise RuntimeError(
                "Address search rate limit reached. Please try again shortly."
            )
        raise RuntimeError(
            f"Address lookup service failed with status {response.status_code}."
        )

    results = []
    seen = set()
    for item in response.json().get("results", []):
        pos = item.get("position") or {}
        addr = item.get("address") or {}
        if "lat" not in pos or "lon" not in pos:
            continue

        freeform = str(addr.get("freeformAddress", "")).strip()
        country = str(addr.get("country", "")).strip()
        if freeform and country and country.lower() not in freeform.lower():
            label = f"{freeform}, {country}"
        else:
            label = freeform or country

        if not label:
            continue

        lat = round(float(pos["lat"]), 6)
        lon = round(float(pos["lon"]), 6)
        dedupe_key = (label.lower(), round(lat, 3), round(lon, 3))
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)

        results.append({"label": label, "lat": lat, "lon": lon})

    cache.set(cache_key, results, timeout=600)
    return results
