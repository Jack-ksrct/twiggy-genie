import {
  Flame,
  Timer,
  IndianRupee,
  Star,
  Sun,
  Soup,
  CloudSun,
  CloudRain,
} from 'lucide-react'

export const prompts = [
  [Flame, 'Something spicy', 'Spicy food under ₹300', 'orange'],
  [Timer, 'In a hurry?', 'Food within 30 minutes', 'green'],
  [IndianRupee, 'Pocket-friendly', 'Meals under ₹200', 'blue'],
  [Star, 'Local favourites', 'Show me top rated dishes', 'gold'],
]

// Suggestions follow kitchen hours in IST, not the viewer's local clock.
export function timePrompt() {
  const h = Number(
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hour12: false,
    }).format(new Date()),
  )
  if (h < 11) return [Sun, 'Morning picks', 'Show me Idli Sambar under ₹300', 'gold']
  if (h < 16) return [Soup, 'Lunch picks', 'Show me Veg Thali under ₹350', 'green']
  if (h < 19) return [Timer, 'Snack time', 'Show me Vada Pav under ₹250', 'orange']
  return [Star, 'Dinner picks', 'Show me Dal Makhani under ₹350', 'blue']
}

// WMO weather codes from Open-Meteo, mapped to dishes in the catalogue.
export function weatherPrompt(code) {
  if (code == null) return [CloudSun, 'Weather picks', 'Show me Dal Makhani under ₹300', 'blue']
  if (code >= 51) return [CloudRain, 'Rainy day', 'Show me Pav Bhaji under ₹300', 'blue']
  if (code <= 1) return [Sun, 'Sunny day', 'Show me Quinoa Salad under ₹300', 'gold']
  if (code <= 3 || (code >= 35 && code <= 48))
    return [CloudSun, 'Cozy weather', 'Show me Masala Dosa under ₹300', 'orange']
  return [CloudSun, 'Weather picks', 'Show me Dal Makhani under ₹300', 'blue']
}

// Every delivery location is a named area inside the selected city. Raw
// latitude/longitude entry is removed so impossible coordinates cannot be sent.
export const deliveryAreas = {
  Bengaluru: [
    ['City centre', 12.9716, 77.5946],
    ['Indiranagar', 12.9784, 77.6408],
    ['Koramangala', 12.9352, 77.6245],
    ['Whitefield', 12.9698, 77.7499],
  ],
  Mumbai: [
    ['City centre', 19.076, 72.8777],
    ['Andheri West', 19.1197, 72.8464],
    ['Bandra West', 19.0596, 72.8295],
    ['Powai', 19.1176, 72.906],
  ],
  Delhi: [
    ['City centre', 28.6139, 77.209],
    ['Connaught Place', 28.6315, 77.2167],
    ['Hauz Khas', 28.5535, 77.1984],
    ['Saket', 28.5228, 77.2066],
  ],
  Hyderabad: [
    ['City centre', 17.385, 78.4867],
    ['Banjara Hills', 17.4124, 78.4482],
    ['Jubilee Hills', 17.4315, 78.4071],
    ['Gachibowli', 17.4401, 78.3489],
  ],
  Chennai: [
    ['City centre', 13.0827, 80.2707],
    ['T. Nagar', 13.0418, 80.2341],
    ['Anna Nagar', 13.0878, 80.2785],
    ['Velachery', 12.9778, 80.2509],
  ],
  Pune: [
    ['City centre', 18.5204, 73.8567],
    ['Koregaon Park', 18.5362, 73.8946],
    ['Baner', 18.559, 73.7868],
    ['Kothrud', 18.5074, 73.8077],
  ],
}

export const orderLabels = {
  PLACED: 'Order placed',
  ACCEPTED: 'Accepted by the kitchen',
  PREPARING: 'In the kitchen',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
}

export const orderTime = (created) =>
  new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(created * 1000))

export function orderRestaurants(receipt) {
  if (receipt.deliveries?.length)
    return receipt.deliveries.map((d) => d.restaurant_name).join(', ')
  if (receipt.restaurant_name) return receipt.restaurant_name
  return [
    ...new Set(
      (receipt.items || [])
        .map((d) => d.restaurant_name || d.r?.name)
        .filter(Boolean),
    ),
  ].join(', ')
}
