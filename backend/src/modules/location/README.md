# Customer Location / Google Maps Backend

## Environment

Add to backend `.env` (do NOT commit the real key):

GOOGLE_MAPS_SERVER_API_KEY=YOUR_SERVER_SIDE_GOOGLE_MAPS_KEY
GOOGLE_MAPS_LANGUAGE_CODE=en
GOOGLE_MAPS_REGION_CODE=IN
GOOGLE_MAPS_AUTOCOMPLETE_RADIUS_METERS=50000
GOOGLE_ROUTES_DISTANCE_CACHE_TTL_MS=900000

The backend keeps the Google key server-side. The Customer App should call these backend endpoints; it should not receive this key.

Google Cloud services to enable:
- Places API (New)
- Geocoding API
- Routes API (Compute Routes)

Delivery eligibility and customer-visible outlet distances use a separate
Routes API request with `travelMode: DRIVE` and the
`routes.distanceMeters` field mask. The default in-memory cache TTL is 15
minutes; set `GOOGLE_ROUTES_DISTANCE_CACHE_TTL_MS` to tune it (set `0` to
disable the cache). The cache is in-memory per backend process. Concurrent
outlet route calculations are capped at three across concurrent requests.
Driving routes can return no route or fail in some areas; those results are
never replaced with straight-line distance. A provider failure returns HTTP 503.
The road-distance cache uses a versioned DRIVE namespace, so earlier unprefixed
TWO_WHEELER cache entries cannot be reused. Check current Routes API pricing,
project quotas, and budget alerts in Google Cloud.

The native map renderer in the Customer Android app will also need its own Android-restricted Maps SDK key later. Keep that separate from this server key.

## Endpoints

All endpoints below require the Customer Bearer access token.

POST /api/customer/location/autocomplete
Body:
{
  "input": "Chandmari Motihari",
  "latitude": 26.6523,
  "longitude": 84.9034,
  "sessionToken": "optional-client-session-token"
}

GET /api/customer/location/places/:placeId

GET /api/customer/location/reverse-geocode?latitude=26.6523&longitude=84.9034

GET /api/customer/location/serviceability?latitude=26.6523&longitude=84.9034

POST /api/customer/location/confirm
Body:
{
  "latitude": 26.6523,
  "longitude": 84.9034,
  "placeId": "optional-google-place-id",
  "formattedAddress": "optional-client-fallback",
  "city": "optional-client-fallback",
  "state": "optional-client-fallback",
  "pincode": "optional-client-fallback"
}

## Intended client flow

1. Get GPS coordinates in the Customer App.
2. Call autocomplete while typing.
3. User selects a prediction.
4. Call place details.
5. Show map pin at returned coordinates.
6. User may drag the pin.
7. Call reverse-geocode for the final pin.
8. Call confirm (or use confirm as the single checkout validation call).
9. Call existing /api/customer/addresses POST to persist the confirmed address.
10. Customer order creation continues to use addressId; backend re-checks serviceability and the serving outlet.
