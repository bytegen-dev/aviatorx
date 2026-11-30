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
  { iata: "AMS", city: "Amsterdam", name: "Amsterdam Airport Schiphol", lat: 52.31, lon: 4.76 },
  { iata: "MAD", city: "Madrid", name: "Madrid–Barajas Airport", lat: 40.49, lon: -3.57 },
  { iata: "BCN", city: "Barcelona", name: "Barcelona–El Prat Airport", lat: 41.3, lon: 2.08 },
  { iata: "FCO", city: "Rome", name: "Leonardo da Vinci–Fiumicino Airport", lat: 41.8, lon: 12.25 },
  { iata: "MUC", city: "Munich", name: "Munich Airport", lat: 48.35, lon: 11.79 },
  { iata: "ZRH", city: "Zurich", name: "Zurich Airport", lat: 47.46, lon: 8.55 },
  { iata: "GVA", city: "Geneva", name: "Geneva Airport", lat: 46.24, lon: 6.11 },
  { iata: "DUB", city: "Dublin", name: "Dublin Airport", lat: 53.43, lon: -6.27 },
  { iata: "MAN", city: "Manchester", name: "Manchester Airport", lat: 53.35, lon: -2.27 },
  { iata: "EDI", city: "Edinburgh", name: "Edinburgh Airport", lat: 55.95, lon: -3.37 },
  { iata: "GLA", city: "Glasgow", name: "Glasgow Airport", lat: 55.87, lon: -4.43 },
  { iata: "BHX", city: "Birmingham", name: "Birmingham Airport", lat: 52.45, lon: -1.75 },
  { iata: "LGW", city: "London", name: "Gatwick Airport", lat: 51.15, lon: -0.18 },
  { iata: "CPH", city: "Copenhagen", name: "Copenhagen Airport", lat: 55.62, lon: 12.65 },
  { iata: "VIE", city: "Vienna", name: "Vienna International Airport", lat: 48.11, lon: 16.57 },
  { iata: "LIS", city: "Lisbon", name: "Lisbon Airport", lat: 38.77, lon: -9.13 },
  { iata: "BRU", city: "Brussels", name: "Brussels Airport", lat: 50.9, lon: 4.48 },
  { iata: "ATH", city: "Athens", name: "Athens International Airport", lat: 37.94, lon: 23.94 },
  { iata: "OSL", city: "Oslo", name: "Oslo Airport, Gardermoen", lat: 60.19, lon: 11.1 },
  { iata: "ARN", city: "Stockholm", name: "Stockholm Arlanda Airport", lat: 59.65, lon: 17.92 },
  { iata: "HEL", city: "Helsinki", name: "Helsinki Airport", lat: 60.32, lon: 24.96 },
  { iata: "IST", city: "Istanbul", name: "Istanbul Airport", lat: 41.26, lon: 28.74 },
  { iata: "MXP", city: "Milan", name: "Milan Malpensa Airport", lat: 45.63, lon: 8.72 },
  { iata: "WAW", city: "Warsaw", name: "Warsaw Chopin Airport", lat: 52.17, lon: 20.97 },
  { iata: "PRG", city: "Prague", name: "Václav Havel Airport Prague", lat: 50.1, lon: 14.26 },
  { iata: "BUD", city: "Budapest", name: "Budapest Ferenc Liszt International Airport", lat: 47.44, lon: 19.26 },
];

export const AIRPORTS: Record<string, Airport> = Object.fromEntries(LIST.map((a) => [a.iata, a]));

export const airport = (iata: string): Airport | undefined => AIRPORTS[iata];
