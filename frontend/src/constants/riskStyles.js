export const RISK_COLORS = {
  Low: "#16a34a",
  Moderate: "#eab308",
  High: "#f97316",
  Severe: "#dc2626",
  "No Travel": "#7f1d1d",
};

export const RISK_BADGE_CLASSES = {
  Low: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Moderate: "bg-yellow-50 text-yellow-800 border-yellow-300",
  High: "bg-orange-50 text-orange-700 border-orange-200",
  Severe: "bg-red-50 text-red-700 border-red-200",
  "No Travel": "bg-red-950 text-white border-red-900",
};

export const RISK_LEGEND_ITEMS = [
  { label: "Low", color: RISK_COLORS.Low },
  { label: "Moderate", color: RISK_COLORS.Moderate },
  { label: "High", color: RISK_COLORS.High },
  { label: "Severe", color: RISK_COLORS.Severe },
  { label: "No Travel", color: RISK_COLORS["No Travel"] },
];
