"""Root URL configuration for the backend."""

from django.urls import include, path
from routing.views import health_check

urlpatterns = [
    path("", health_check, name="root_health_check"),
    path("api/", include("routing.urls")),
]
