# Weather-Aware Truck Routing

A full-stack web application that helps truck drivers choose the safest route based on hourly weather forecasts at checkpoint arrival times (ETAs), truck load weight rules, and travel time.

## Key Features

- **Worldwide Address Autocomplete:** Mandatory origin and destination selection powered by the TomTom Search API.
- **Up to 3 Truck Routes:** Generates alternative truck-friendly routes considering vehicle load weight.
- **ETA-Based Weather Checkpoints:** Samples checkpoints every `10`, `25`, or `50` miles and checks forecasted wind, rain, and snow at the truck's estimated arrival time.
- **Risk & Load-Weight Scoring:** Classifies checkpoints (`Low`, `Moderate`, `High`, `Severe`, `No Travel`), highlights a red warning banner if all routes hit `No Travel` conditions, and recommends the safest route.
- **0–48 Hour Corridor Grid Heatmap:** Displays a green-to-red weather intensity grid around the selected route with a `0–48h` forecast slider and interactive checkpoint risk filters.

## Tech Stack, Map Library & APIs

| Layer | Technology / Service | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React, Vite, Tailwind CSS | Responsive split-screen UI and route comparison cards |
| **Map & Heatmap** | **MapLibre GL JS** (OpenFreeMap Liberty) | Interactive road map, route lines, hover checkpoints, and grid heatmap |
| **Backend** | Python, Django, Django REST Framework | Validation, route sampling, weather batching, risk & ranking logic |
| **Routing API** | **TomTom Routing API** | Up to 3 alternative truck routes (`travelMode=truck`) |
| **Weather API** | **Open-Meteo API** | Hourly wind speed, rain, and snowfall forecasts |
| **Geocoding API** | **TomTom Search API** | Worldwide address search and typeahead autocomplete |

## How to Start the Project Locally

### Prerequisites
- **Python 3.11+**
- **Node.js 18+** and **npm**
- A free **TomTom API Key** from https://developer.tomtom.com

### 1. Start the Backend (Django)

```bash
cd backend
python -m venv venv
```

Activate the virtual environment:
- **Windows (PowerShell):**
  ```powershell
  .\venv\Scripts\Activate.ps1
  ```
- **macOS / Linux:**
  ```bash
  source venv/bin/activate
  ```

Install dependencies and configure environment variables:
```bash
pip install -r requirements.txt
cp .env.example .env
```

Open `backend/.env` and add your TomTom API key:
```env
TOMTOM_API_KEY=your_tomtom_api_key_here
```

Run the backend server:
```bash
python manage.py runserver
```
The backend API will run at `http://127.0.0.1:8000`.

### 2. Start the Frontend (React + Vite)

Open a second terminal:
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
The frontend app will open at `http://localhost:5173`.
