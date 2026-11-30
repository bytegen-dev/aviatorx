export type Airport = { iata: string; city: string; name: string; lat: number; lon: number };

// A small lookup table, enough for the demo markets. Add more rows as needed.
const LIST: Airport[] = [
  { iata: "JFK", city: "New York", name: "John F. Kennedy International Airport", lat: 40.64, lon: -73.78 },
  { iata: "LHR", city: "London", name: "Heathrow Airport", lat: 51.47, lon: -0.45 },
  { iata: "DXB", city: "Dubai", name: "Dubai International Airport", lat: 25.25, lon: 55.36 },
  { iata: "SIN", city: "Singapore", name: "Singapore Changi Airport", lat: 1.36, lon: 103.99 },
  { iata: "LAX", city: "Los Angeles", name: "Los Angeles International Airport", lat: 33.94, lon: -118.41 },
  { iata: "HND", city: "Tokyo", name: "Haneda Airport", lat: 35.55, lon: 139.78 },
  { iata: "CDG", city: "Paris", name: "Charles de Gaulle Airport", lat: 49.01, lon: 2.55 },
  { iata: "SYD", city: "Sydney", name: "Sydney Airport", lat: -33.94, lon: 151.18 },
  { iata: "LOS", city: "Lagos", name: "Murtala Muhammed International Airport", lat: 6.58, lon: 3.32 },
  { iata: "SFO", city: "San Francisco", name: "San Francisco International Airport", lat: 37.62, lon: -122.38 },
  { iata: "FRA", city: "Frankfurt", name: "Frankfurt Airport", lat: 50.03, lon: 8.57 },
  { iata: "GRU", city: "Sao Paulo", name: "Guarulhos International Airport", lat: -23.43, lon: -46.47 },
  { iata: "JNB", city: "Johannesburg", name: "O. R. Tambo International Airport", lat: -26.14, lon: 28.25 },
  { iata: "DEL", city: "Delhi", name: "Indira Gandhi International Airport", lat: 28.56, lon: 77.1 },
];

export const AIRPORTS: Record<string, Airport> = Object.fromEntries(LIST.map((a) => [a.iata, a]));

export const airport = (iata: string): Airport | undefined => AIRPORTS[iata];
