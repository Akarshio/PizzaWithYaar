import axios, {
  AxiosError,
} from "axios";

import type {
  Coordinates,
  LocationAddressComponent,
  PlaceAutocompletePrediction,
  PlaceDetailsResult,
  ResolvedAddress,
} from "./location.types.js";

const GOOGLE_PLACES_AUTOCOMPLETE_URL =
  "https://places.googleapis.com/v1/places:autocomplete";

const GOOGLE_PLACE_DETAILS_BASE_URL =
  "https://places.googleapis.com/v1/places";

const GOOGLE_GEOCODE_LOCATION_URL =
  "https://geocode.googleapis.com/v4/geocode/location";

const GOOGLE_ROUTES_COMPUTE_URL =
  "https://routes.googleapis.com/directions/v2:computeRoutes";

const getGoogleMapsApiKey = (): string => {
  const apiKey =
    process.env.GOOGLE_MAPS_SERVER_API_KEY?.trim();

  if (!apiKey) {
    throw new Error(
      "Google Maps API is not configured. Set GOOGLE_MAPS_SERVER_API_KEY on the backend.",
    );
  }

  return apiKey;
};

const getLanguageCode = (): string =>
  process.env.GOOGLE_MAPS_LANGUAGE_CODE?.trim() ||
  "en";

const getRegionCode = (): string =>
  process.env.GOOGLE_MAPS_REGION_CODE?.trim() ||
  "IN";

const getAutocompleteRadiusMeters = (): number => {
  const value = Number(
    process.env.GOOGLE_MAPS_AUTOCOMPLETE_RADIUS_METERS ??
      "50000",
  );

  if (!Number.isFinite(value) || value <= 0) {
    return 50000;
  }

  return Math.min(value, 50000);
};

const googleClient = axios.create({
  timeout: 10000,
});

export const validateCoordinates = (
  latitude: number,
  longitude: number,
): Coordinates => {
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw new Error("Invalid latitude");
  }

  if (
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error("Invalid longitude");
  }

  return {
    latitude,
    longitude,
  };
};

const toStringOrNull = (
  value: unknown,
): string | null =>
  typeof value === "string" && value.trim()
    ? value.trim()
    : null;

const getPredictionText = (
  value: unknown,
): string | null => {
  if (!value || typeof value !== "object") {
    return null;
  }

  const object = value as Record<string, unknown>;
  return toStringOrNull(object.text);
};

const getPredictionStructuredText = (
  value: unknown,
): {
  primaryText: string | null;
  secondaryText: string | null;
} => {
  if (!value || typeof value !== "object") {
    return {
      primaryText: null,
      secondaryText: null,
    };
  }

  const object =
    value as Record<string, unknown>;

  const mainText =
    object.mainText &&
    typeof object.mainText === "object"
      ? (object.mainText as Record<string, unknown>)
      : null;

  const secondaryText =
    object.secondaryText &&
    typeof object.secondaryText === "object"
      ? (object.secondaryText as Record<string, unknown>)
      : null;

  return {
    primaryText:
      mainText
        ? toStringOrNull(mainText.text)
        : null,

    secondaryText:
      secondaryText
        ? toStringOrNull(secondaryText.text)
        : null,
  };
};

const normalizeGoogleAddressComponents = (
  raw: unknown,
): LocationAddressComponent[] => {
  if (!Array.isArray(raw)) {
    return [];
  }

  const normalized: LocationAddressComponent[] = [];

  for (const component of raw) {
    if (
      !component ||
      typeof component !== "object"
    ) {
      continue;
    }

    const object =
      component as Record<string, unknown>;

    const longText =
      toStringOrNull(object.longText) ??
      toStringOrNull(object.long_name);

    const shortText =
      toStringOrNull(object.shortText) ??
      toStringOrNull(object.short_name) ??
      undefined;

    const types = Array.isArray(object.types)
      ? object.types.filter(
          (type): type is string =>
            typeof type === "string",
        )
      : [];

    if (!longText) {
      continue;
    }

    const normalizedComponent:
      LocationAddressComponent = {
      longText,
      ...(shortText
        ? { shortText }
        : {}),
      types,
    };

    normalized.push(
      normalizedComponent,
    );
  }

  return normalized;
};

const findComponent = (
  components: LocationAddressComponent[],
  preferredTypes: string[],
): LocationAddressComponent | null => {
  for (const type of preferredTypes) {
    const match = components.find((component) =>
      component.types.includes(type),
    );

    if (match) {
      return match;
    }
  }

  return null;
};

const extractCoordinates = (
  rawLocation: unknown,
): Coordinates | null => {
  if (
    !rawLocation ||
    typeof rawLocation !== "object"
  ) {
    return null;
  }

  const location =
    rawLocation as Record<string, unknown>;

  const latitude = Number(
    location.latitude,
  );

  const longitude = Number(
    location.longitude,
  );

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return null;
  }

  try {
    return validateCoordinates(
      latitude,
      longitude,
    );
  } catch {
    return null;
  }
};

const normalizeResolvedAddress = (
  raw: Record<string, unknown>,
): ResolvedAddress => {
  const components =
    normalizeGoogleAddressComponents(
      raw.addressComponents,
    );

  const coordinates =
    extractCoordinates(
      raw.location,
    );

  if (!coordinates) {
    throw new Error(
      "Google Maps returned an address without valid coordinates",
    );
  }

  const postalCode = findComponent(
    components,
    ["postal_code"],
  );

  const city = findComponent(
    components,
    [
      "locality",
      "postal_town",
      "administrative_area_level_2",
    ],
  );

  const state = findComponent(
    components,
    ["administrative_area_level_1"],
  );

  const country = findComponent(
    components,
    ["country"],
  );

  return {
    formattedAddress:
      toStringOrNull(
        raw.formattedAddress,
      ) ??
      toStringOrNull(
        raw.formatted_address,
      ) ??
      "",

    latitude:
      coordinates.latitude,

    longitude:
      coordinates.longitude,

    placeId:
      toStringOrNull(
        raw.placeId,
      ) ??
      toStringOrNull(
        raw.place_id,
      ),

    pincode:
      postalCode?.longText ??
      null,

    city:
      city?.longText ??
      null,

    state:
      state?.longText ??
      null,

    countryCode:
      country?.shortText ??
      null,

    components,
  };
};

const normalizeGoogleError = (
  error: unknown,
  operation: string,
): Error => {
  if (axios.isAxiosError(error)) {
    const axiosError =
      error as AxiosError<Record<string, unknown>>;

    const googleMessage =
      axiosError.response?.data &&
      typeof axiosError.response.data === "object"
        ? toStringOrNull(
            (
              axiosError.response.data as Record<string, unknown>
            ).error &&
            typeof (
              axiosError.response.data as Record<string, unknown>
            ).error === "object"
              ? (
                  (
                    axiosError.response.data as Record<string, unknown>
                  ).error as Record<string, unknown>
                ).message
              : null,
          )
        : null;

    return new Error(
      googleMessage ||
        `Google Maps ${operation} failed (${axiosError.response?.status ?? "network error"})`,
    );
  }

  return error instanceof Error
    ? error
    : new Error(
        `Google Maps ${operation} failed`,
      );
};

export const autocompletePlaces =
  async (
    input: string,
    options?: {
      latitude?: number;
      longitude?: number;
      sessionToken?: string;
    },
  ): Promise<PlaceAutocompletePrediction[]> => {
    const cleanInput = input.trim();

    if (cleanInput.length < 2) {
      return [];
    }

    if (cleanInput.length > 200) {
      throw new Error(
        "Search input is too long",
      );
    }

    let locationBias:
      | {
          circle: {
            center: Coordinates;
            radius: number;
          };
        }
      | undefined;

    if (
      options?.latitude !== undefined ||
      options?.longitude !== undefined
    ) {
      if (
        options.latitude === undefined ||
        options.longitude === undefined
      ) {
        throw new Error(
          "Both latitude and longitude are required for location bias",
        );
      }

      const coordinates =
        validateCoordinates(
          options.latitude,
          options.longitude,
        );

      locationBias = {
        circle: {
          center: coordinates,
          radius:
            getAutocompleteRadiusMeters(),
        },
      };
    }

    try {
      const response =
        await googleClient.post(
          GOOGLE_PLACES_AUTOCOMPLETE_URL,
          {
            input: cleanInput,
            includedRegionCodes: [
              getRegionCode().toLowerCase(),
            ],
            languageCode:
              getLanguageCode(),
            locationBias,
            ...(options?.sessionToken
              ? {
                  sessionToken:
                    options.sessionToken,
                }
              : {}),
          },
          {
            headers: {
              "Content-Type":
                "application/json",
              "X-Goog-Api-Key":
                getGoogleMapsApiKey(),
              "X-Goog-FieldMask":
                [
                  "suggestions.placePrediction.place",
                  "suggestions.placePrediction.placeId",
                  "suggestions.placePrediction.text",
                  "suggestions.placePrediction.structuredFormat",
                ].join(","),
            },
          },
        );

      const rawSuggestions =
        Array.isArray(
          response.data?.suggestions,
        )
          ? response.data.suggestions
          : [];

      return rawSuggestions
        .map((suggestion: unknown) => {
          if (
            !suggestion ||
            typeof suggestion !== "object"
          ) {
            return null;
          }

          const object =
            suggestion as Record<string, unknown>;

          if (
            !object.placePrediction ||
            typeof object.placePrediction !==
              "object"
          ) {
            return null;
          }

          const prediction =
            object.placePrediction as Record<
              string,
              unknown
            >;

          const placeId =
            toStringOrNull(
              prediction.placeId,
            );

          const placeResourceName =
            toStringOrNull(
              prediction.place,
            );

          const fullText =
            getPredictionText(
              prediction.text,
            );

          const structured =
            getPredictionStructuredText(
              prediction.structuredFormat,
            );

          if (
            !placeId ||
            !fullText
          ) {
            return null;
          }

          return {
            placeId,
            placeResourceName,
            primaryText:
              structured.primaryText ??
              fullText,
            secondaryText:
              structured.secondaryText,
            fullText,
          } satisfies PlaceAutocompletePrediction;
        })
        .filter(
          (
            prediction: PlaceAutocompletePrediction | null,
          ): prediction is PlaceAutocompletePrediction =>
            prediction !== null,
        );
    } catch (error) {
      throw normalizeGoogleError(
        error,
        "autocomplete",
      );
    }
  };

export const getPlaceDetails =
  async (
    placeId: string,
    sessionToken?: string,
  ): Promise<PlaceDetailsResult> => {
    const cleanPlaceId =
      placeId.trim();

    if (!cleanPlaceId) {
      throw new Error(
        "Place ID is required",
      );
    }

    try {
      const response =
        await googleClient.get(
          `${GOOGLE_PLACE_DETAILS_BASE_URL}/${encodeURIComponent(cleanPlaceId)}`,
          {
            params: {
              languageCode:
                getLanguageCode(),
              regionCode:
                getRegionCode(),
              ...(sessionToken
                ? { sessionToken }
                : {}),
            },
            headers: {
              "X-Goog-Api-Key":
                getGoogleMapsApiKey(),
              "X-Goog-FieldMask":
                [
                  "id",
                  "displayName",
                  "formattedAddress",
                  "location",
                  "addressComponents",
                  "types",
                  "googleMapsUri",
                ].join(","),
            },
          },
        );

      const raw =
        (response.data ?? {}) as Record<
          string,
          unknown
        >;

      const resolved =
        normalizeResolvedAddress(
          raw,
        );

      const displayName =
        raw.displayName &&
        typeof raw.displayName === "object"
          ? toStringOrNull(
              (
                raw.displayName as Record<
                  string,
                  unknown
                >
              ).text,
            )
          : null;

      const types = Array.isArray(
        raw.types,
      )
        ? raw.types.filter(
            (type): type is string =>
              typeof type === "string",
          )
        : [];

      return {
        ...resolved,
        name: displayName,
        types,
        googleMapsUri:
          toStringOrNull(
            raw.googleMapsUri,
          ),
      };
    } catch (error) {
      throw normalizeGoogleError(
        error,
        "place details",
      );
    }
  };

export const reverseGeocode =
  async (
    latitude: number,
    longitude: number,
  ): Promise<ResolvedAddress> => {
    const coordinates =
      validateCoordinates(
        latitude,
        longitude,
      );

    try {
      const response =
        await googleClient.get(
          GOOGLE_GEOCODE_LOCATION_URL,
          {
            params: {
              "location.latitude":
                coordinates.latitude,
              "location.longitude":
                coordinates.longitude,
              languageCode:
                getLanguageCode(),
              regionCode:
                getRegionCode(),
            },
            headers: {
              "X-Goog-Api-Key":
                getGoogleMapsApiKey(),
              "X-Goog-FieldMask":
                [
                  "results.placeId",
                  "results.formattedAddress",
                  "results.addressComponents",
                  "results.location",
                ].join(","),
            },
          },
        );

      const rawResults =
        Array.isArray(
          response.data?.results,
        )
          ? response.data.results
          : [];

      if (!rawResults.length) {
        throw new Error(
          "No address found for this location",
        );
      }

      const firstResult =
        rawResults[0];

      if (
        !firstResult ||
        typeof firstResult !== "object"
      ) {
        throw new Error(
          "Google Maps returned an invalid address result",
        );
      }

      const normalized =
        normalizeResolvedAddress(
          firstResult as Record<
            string,
            unknown
          >,
        );

      /*
       * The reverse-geocoder should preserve the exact pin
       * coordinates selected by the customer instead of replacing
       * them with the nearest address centroid.
       */
      return {
        ...normalized,
        latitude:
          coordinates.latitude,
        longitude:
          coordinates.longitude,
      };
    } catch (error) {
      throw normalizeGoogleError(
        error,
        "reverse geocoding",
      );
    }
  };

export const isGoogleMapsConfigured =
  (): boolean =>
    Boolean(
      process.env.GOOGLE_MAPS_SERVER_API_KEY?.trim(),
    );


// ============================================================
// DRIVING ROUTE / ETA SUPPORT
//
// This is intentionally additive. Existing Places, Place Details,
// and Reverse Geocoding behaviour is unchanged.
// ============================================================

export const getDrivingRouteEstimate =
  async (
    origin: Coordinates,
    destination: Coordinates,
  ): Promise<{
    durationSeconds: number;
  }> => {
    const from = validateCoordinates(
      origin.latitude,
      origin.longitude,
    );

    const to = validateCoordinates(
      destination.latitude,
      destination.longitude,
    );

    try {
      const response =
        await googleClient.post(
          GOOGLE_ROUTES_COMPUTE_URL,
          {
            origin: {
              location: {
                latLng: {
                  latitude: from.latitude,
                  longitude: from.longitude,
                },
              },
            },
            destination: {
              location: {
                latLng: {
                  latitude: to.latitude,
                  longitude: to.longitude,
                },
              },
            },
            travelMode: "DRIVE",
            routingPreference: "TRAFFIC_AWARE",
            computeAlternativeRoutes: false,
            routeModifiers: {
              avoidTolls: false,
              avoidHighways: false,
              avoidFerries: false,
            },
            languageCode: getLanguageCode(),
            units: "METRIC",
          },
          {
            headers: {
              "Content-Type": "application/json",
              "X-Goog-Api-Key": getGoogleMapsApiKey(),
              "X-Goog-FieldMask":
                "routes.duration",
            },
          },
        );

      const route =
        response.data?.routes?.[0];

      const durationText =
        typeof route?.duration === "string"
          ? route.duration.trim()
          : "";

      const durationMatch =
        durationText.match(
          /^(\d+(?:\.\d+)?)s$/i,
        );

      const durationSeconds =
        durationMatch
          ? Number(durationMatch[1])
          : NaN;

      if (
        !Number.isFinite(durationSeconds) ||
        durationSeconds <= 0
      ) {
        throw new Error(
          "Google Routes API returned no usable route duration",
        );
      }

      return {
        durationSeconds,
      };
    } catch (error) {
      throw normalizeGoogleError(
        error,
        "driving route calculation",
      );
    }
  };


// ============================================================
// DRIVE ROAD DISTANCE SUPPORT
//
// Kept independent from getDrivingRouteEstimate so delivery-distance
// changes cannot alter the existing ETA duration route, cache, or fallback.
// ============================================================

export class GoogleRoutesDistanceUnavailableError extends Error {
  readonly code = "GOOGLE_ROUTES_DISTANCE_UNAVAILABLE";
  readonly statusCode = 503;

  constructor(message = "Driving road distance is temporarily unavailable") {
    super(message);
    this.name = "GoogleRoutesDistanceUnavailableError";
  }
}

export const isGoogleRoutesDistanceUnavailableError = (
  error: unknown,
): error is GoogleRoutesDistanceUnavailableError =>
  error instanceof GoogleRoutesDistanceUnavailableError ||
  (Boolean(error) && typeof error === "object" &&
    (error as { code?: unknown }).code === "GOOGLE_ROUTES_DISTANCE_UNAVAILABLE");

const DEFAULT_ROAD_DISTANCE_CACHE_TTL_MS = 15 * 60 * 1000;
// Versioned mode namespace prevents legacy unprefixed TWO_WHEELER entries
// from being read as DRIVE distances, even if cache storage is later shared.
export const ROAD_DISTANCE_CACHE_NAMESPACE = "GOOGLE_ROUTES_DRIVE_DISTANCE_V1";
const MAX_ROAD_DISTANCE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const NO_ROUTE_CACHE_TTL_MS = 60 * 1000;
const MAX_ROAD_DISTANCE_CACHE_ENTRIES = 5_000;

interface RoadDistanceCacheEntry {
  distanceKm: number | null;
  expiresAt: number;
}

const roadDistanceCache = new Map<string, RoadDistanceCacheEntry>();
const roadDistanceInFlight = new Map<string, Promise<number | null>>();

const getRoadDistanceCacheTtlMs = (): number => {
  const configured = process.env.GOOGLE_ROUTES_DISTANCE_CACHE_TTL_MS;

  if (configured === undefined || configured.trim() === "") {
    return DEFAULT_ROAD_DISTANCE_CACHE_TTL_MS;
  }

  const value = Number(configured);
  if (!Number.isFinite(value) || value < 0) {
    return DEFAULT_ROAD_DISTANCE_CACHE_TTL_MS;
  }

  return Math.min(value, MAX_ROAD_DISTANCE_CACHE_TTL_MS);
};

export const getRoadDistanceCacheKey = (
  origin: Coordinates,
  destination: Coordinates,
): string =>
  [
    ROAD_DISTANCE_CACHE_NAMESPACE,
    ...[
      origin.latitude,
      origin.longitude,
      destination.latitude,
      destination.longitude,
    ].map((coordinate) => coordinate.toFixed(6)),
  ].join(":");

const readCachedRoadDistance = (
  key: string,
  now: number,
): number | null | undefined => {
  const cached = roadDistanceCache.get(key);
  if (!cached) return undefined;

  if (cached.expiresAt <= now) {
    roadDistanceCache.delete(key);
    return undefined;
  }

  // Refresh insertion order to keep frequently used route pairs in the cache.
  roadDistanceCache.delete(key);
  roadDistanceCache.set(key, cached);
  return cached.distanceKm;
};

const cacheRoadDistance = (
  key: string,
  distanceKm: number | null,
  now: number,
): void => {
  const ttlMs = getRoadDistanceCacheTtlMs();
  if (ttlMs <= 0) return;

  const effectiveTtl = distanceKm === null
    ? Math.min(ttlMs, NO_ROUTE_CACHE_TTL_MS)
    : ttlMs;

  roadDistanceCache.delete(key);
  roadDistanceCache.set(key, {
    distanceKm,
    expiresAt: now + effectiveTtl,
  });

  while (roadDistanceCache.size > MAX_ROAD_DISTANCE_CACHE_ENTRIES) {
    const oldestKey = roadDistanceCache.keys().next().value;
    if (oldestKey === undefined) break;
    roadDistanceCache.delete(oldestKey);
  }
};

const requestDrivingRoadDistance = async (
  origin: Coordinates,
  destination: Coordinates,
): Promise<number | null> => {
  try {
    const response = await googleClient.post(
      GOOGLE_ROUTES_COMPUTE_URL,
      {
        origin: {
          location: {
            latLng: {
              latitude: origin.latitude,
              longitude: origin.longitude,
            },
          },
        },
        destination: {
          location: {
            latLng: {
              latitude: destination.latitude,
              longitude: destination.longitude,
            },
          },
        },
        travelMode: "DRIVE",
        computeAlternativeRoutes: false,
      },
      {
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": getGoogleMapsApiKey(),
          "X-Goog-FieldMask": "routes.distanceMeters",
        },
      },
    );

    const routes = response.data?.routes;
    if (!Array.isArray(routes)) {
      throw new GoogleRoutesDistanceUnavailableError(
        "Google Routes API returned an invalid driving route response",
      );
    }

    if (routes.length === 0) {
      // A successful response with no route is a genuine no-route result,
      // not a provider outage and never a reason to use Haversine.
      return null;
    }

    const distanceMeters = routes[0]?.distanceMeters;
    if (
      typeof distanceMeters !== "number" ||
      !Number.isFinite(distanceMeters) ||
      distanceMeters < 0
    ) {
      throw new GoogleRoutesDistanceUnavailableError(
        "Google Routes API returned a missing or invalid driving distance",
      );
    }

    return distanceMeters / 1000;
  } catch (error) {
    if (error instanceof GoogleRoutesDistanceUnavailableError) {
      throw error;
    }

    const normalized = normalizeGoogleError(
      error,
      "driving route distance calculation",
    );

    throw new GoogleRoutesDistanceUnavailableError(
      `Driving road distance is unavailable: ${normalized.message}`,
    );
  }
};

/**
 * Returns the Google DRIVE road distance in kilometres, or null
 * when Google confirms that no route exists. Provider failures throw a typed
 * 503 error. No Haversine or alternate-routing-mode fallback is ever used.
 */
export const getDrivingRouteDistance = async (
  origin: Coordinates,
  destination: Coordinates,
): Promise<number | null> => {
  // Validate outside the provider-error wrapper so malformed coordinates
  // remain client/data validation failures instead of being mislabeled 503s.
  const from = validateCoordinates(origin.latitude, origin.longitude);
  const to = validateCoordinates(destination.latitude, destination.longitude);
  const key = getRoadDistanceCacheKey(from, to);
  const now = Date.now();
  const cached = readCachedRoadDistance(key, now);

  if (cached !== undefined) {
    return cached;
  }

  const existingRequest = roadDistanceInFlight.get(key);
  if (existingRequest) {
    return existingRequest;
  }

  const request = requestDrivingRoadDistance(from, to)
    .then((distanceKm) => {
      cacheRoadDistance(key, distanceKm, Date.now());
      return distanceKm;
    })
    .finally(() => {
      roadDistanceInFlight.delete(key);
    });

  roadDistanceInFlight.set(key, request);
  return request;
};
