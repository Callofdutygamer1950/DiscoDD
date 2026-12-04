// Preset pickup / dropoff spots. `unit` means riders must type that before booking.
// To add a spot, copy a line and change the name and coordinates.
// (Later, a spot could get its own price, e.g. The Heights at $5 – not used yet.)
export const PLACES = [
  { name: "The Ivy",               lat: 41.060248, lng: -80.030174, unit: "Apartment number" },
  { name: "The Grove",             lat: 41.053772, lng: -80.034216, unit: "Building number" },
  { name: "South Rock Apartments", lat: 41.055328, lng: -80.036492, unit: "Building number" },
  { name: "Campus Side",           lat: 41.055994, lng: -80.035570, unit: "Apartment number" },
  { name: "Pine Glenn",            lat: 41.057505, lng: -80.037800, unit: "Apartment number" },
  { name: "Building A",            lat: 41.065365, lng: -80.042598 },
  { name: "Building B",            lat: 41.064194, lng: -80.043650 },
  { name: "Watson",                lat: 41.065029, lng: -80.042748 },
  { name: "Building D",            lat: 41.064969, lng: -80.041223 },
  { name: "Building E",            lat: 41.063903, lng: -80.042874 },
  { name: "GHill",                 lat: 41.062201, lng: -80.054980 },
  { name: "Stone Crest",           lat: 41.058667, lng: -80.054220, unit: "Apartment number" },
  { name: "Sheetz",                lat: 41.064794, lng: -80.056719 },
  { name: "Coney",                 lat: 41.071977, lng: -80.051985 },
  { name: "The Heights",           lat: 41.075259, lng: -80.049594, unit: "Apartment number" },
];

export const PRICE_CENTS = 400;   // per person
export const SQUEEZE_OVER = 6;    // more than this shows the tight-squeeze warning
export const MAX_PEOPLE = 15;
export const MAP_CENTER = [41.0625, -80.044];   // Slippery Rock campus
export const MIN_TRIP_M = 150;                    // pins closer than this to the other end are refused
export const SERVICE_RADIUS_M = 5 * 1609.34;      // pins must be within 5 miles of MAP_CENTER
