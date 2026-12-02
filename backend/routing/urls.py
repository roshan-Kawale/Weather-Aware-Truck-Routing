"""URL routing for the weather-aware truck routing API."""

from django.urls import path
from . import views

urlpatterns = [
    path("health/", views.health_check, name="health_check"),
    path("geocode/", views.geocode_addresses, name="geocode_addresses"),
    path("prepare-routes/", views.prepare_routes, name="prepare_routes"),
    path("evaluate-weather/", views.evaluate_weather, name="evaluate_weather"),
    path("analyze-routes/", views.analyze_routes, name="analyze_routes"),
]
