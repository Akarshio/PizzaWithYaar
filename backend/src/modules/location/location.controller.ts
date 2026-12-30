import type { Request, Response } from "express";
import type { AuthenticatedCustomerRequest } from "../customers/customerAuth.middleware.js";

import {
  checkCustomerServiceability,
  checkCustomerTakeawayAvailability,
  getCustomerTakeawayOutlets,
  getCustomerDeliveryCharge,
  getDeliveryRadiusKm,
  getDefaultCustomerBrowseOutlet,
} from "../serviceability/serviceability.service.js";

import {
  autocompletePlaces,
  getPlaceDetails,
  isGoogleMapsConfigured,
  reverseGeocode,
  validateCoordinates,
  isGoogleRoutesDistanceUnavailableError,
} from "./googleMaps.service.js";

const getCustomerId = (
  req: AuthenticatedCustomerRequest,
): string => {
  const customerId =
    req.customer?.id;

  if (!customerId) {
    throw new Error(
      "Customer authentication required",
    );
  }

  return customerId;
};

const parseOptionalCoordinate = (
  value: unknown,
  field: string,
): number | undefined => {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return undefined;
  }

  const parsed =
    typeof value === "number"
      ? value
      : Number(value);

  if (!Number.isFinite(parsed)) {
    throw new Error(
      `Invalid ${field}`,
    );
  }

  return parsed;
};

const parseRequiredCoordinate = (
  value: unknown,
  field: string,
): number => {
  const parsed =
    parseOptionalCoordinate(
      value,
      field,
    );

  if (parsed === undefined) {
    throw new Error(
      `${field} is required`,
    );
  }

  return parsed;
};

const parseOptionalCartValue = (
  value: unknown,
): number | undefined => {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return undefined;
  }

  const parsed =
    typeof value === "number"
      ? value
      : Number(value);

  if (
    !Number.isFinite(parsed) ||
    parsed < 0
  ) {
    throw new Error(
      "Invalid cart value",
    );
  }

  return parsed;
};

/**
 * Public, non-account location bootstrap (mounted before requireCustomerAuth
 * in location.routes.ts). Called once when the app starts so it can show
 * the delivery area / nearest-outlet state before login. Takes raw
 * coordinates only — no customer/session state — and returns the same
 * address + serviceability shape the authenticated endpoints use.
 */
export const defaultBrowseOutletController =
  async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const outlet = await getDefaultCustomerBrowseOutlet();

      res.status(200).json({
        success: true,
        data: { outlet },
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to resolve default browse outlet",
      });
    }
  };

export const resolveCurrentLocationController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const body =
        req.body ?? {};

      const latitude =
        parseRequiredCoordinate(
          body.latitude,
          "latitude",
        );

      const longitude =
        parseRequiredCoordinate(
          body.longitude,
          "longitude",
        );

      validateCoordinates(
        latitude,
        longitude,
      );

      const serviceability =
        await checkCustomerServiceability(
          latitude,
          longitude,
        );

      let address: Awaited<
        ReturnType<typeof reverseGeocode>
      > | null = null;

      if (isGoogleMapsConfigured()) {
        try {
          address =
            await reverseGeocode(
              latitude,
              longitude,
            );
        } catch {
          // Reverse geocode is best-effort here — the app can still show
          // serviceability/coordinates and fill in the address later via
          // /reverse-geocode or /confirm once the customer is authenticated.
          address = null;
        }
      }

      res.status(200).json({
        success: true,
        data: {
          coordinates: {
            latitude,
            longitude,
          },
          address,
          serviceability,
          deliveryRadiusKm:
            getDeliveryRadiusKm(),
        },
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to resolve current location";

      const status =
        isGoogleRoutesDistanceUnavailableError(error) ||
        message.includes("Google Maps API is not configured")
          ? 503
          : 400;

      res.status(status).json({
        success: false,
        message,
      });
    }
  };

export const autocompleteController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const {
        input,
        latitude,
        longitude,
        sessionToken,
      } = req.body ?? {};

      if (
        typeof input !== "string" ||
        input.trim().length < 2
      ) {
        res.status(400).json({
          success: false,
          message:
            "Search input must contain at least 2 characters",
        });

        return;
      }

      const normalizedInput =
        input.trim();

      if (normalizedInput.length > 200) {
        res.status(400).json({
          success: false,
          message:
            "Search input must not exceed 200 characters",
        });

        return;
      }

      const parsedLatitude =
        parseOptionalCoordinate(
          latitude,
          "latitude",
        );

      const parsedLongitude =
        parseOptionalCoordinate(
          longitude,
          "longitude",
        );

      if (
        parsedLatitude === undefined !==
        (parsedLongitude === undefined)
      ) {
        res.status(400).json({
          success: false,
          message:
            "latitude and longitude must be provided together",
        });

        return;
      }

      if (
        sessionToken !== undefined &&
        (
          typeof sessionToken !== "string" ||
          sessionToken.length > 36
        )
      ) {
        res.status(400).json({
          success: false,
          message:
            "Invalid session token",
        });

        return;
      }

      const predictions =
        await autocompletePlaces(
          normalizedInput,
          {
            latitude:
              parsedLatitude,
            longitude:
              parsedLongitude,
            sessionToken:
              typeof sessionToken === "string"
                ? sessionToken.trim()
                : undefined,
          },
        );

      res.status(200).json({
        success: true,
        data: {
          predictions,
          regionCode:
            process.env.GOOGLE_MAPS_REGION_CODE?.trim() ||
            "IN",
        },
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to search locations";

      const status =
        message.includes("Google Maps API is not configured")
          ? 503
          : 400;

      res.status(status).json({
        success: false,
        message,
      });
    }
  };

export const placeDetailsController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const placeId =
        Array.isArray(req.params.placeId)
          ? req.params.placeId[0]
          : req.params.placeId;

      if (
        !placeId ||
        !placeId.trim()
      ) {
        res.status(400).json({
          success: false,
          message:
            "Place ID is required",
        });

        return;
      }

      const normalizedPlaceId =
        placeId.trim();

      if (normalizedPlaceId.length > 512) {
        res.status(400).json({
          success: false,
          message: "Invalid place ID",
        });

        return;
      }

      const sessionTokenRaw =
        req.query.sessionToken;

      const sessionToken =
        typeof sessionTokenRaw === "string" &&
        sessionTokenRaw.trim() &&
        sessionTokenRaw.length <= 36
          ? sessionTokenRaw.trim()
          : undefined;

      const place =
        await getPlaceDetails(
          normalizedPlaceId,
          sessionToken,
        );

      res.status(200).json({
        success: true,
        data: {
          place,
        },
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to get place details";

      const status =
        message.includes("Google Maps API is not configured")
          ? 503
          : 400;

      res.status(status).json({
        success: false,
        message,
      });
    }
  };

export const reverseGeocodeController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const latitude =
        parseRequiredCoordinate(
          req.query.latitude,
          "latitude",
        );

      const longitude =
        parseRequiredCoordinate(
          req.query.longitude,
          "longitude",
        );

      validateCoordinates(
        latitude,
        longitude,
      );

      const address =
        await reverseGeocode(
          latitude,
          longitude,
        );

      res.status(200).json({
        success: true,
        data: {
          address,
        },
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to reverse geocode location";

      const status =
        message.includes("Google Maps API is not configured")
          ? 503
          : 400;

      res.status(status).json({
        success: false,
        message,
      });
    }
  };

export const takeawayAvailabilityController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const latitude = parseRequiredCoordinate(
        req.query.latitude,
        "latitude",
      );
      const longitude = parseRequiredCoordinate(
        req.query.longitude,
        "longitude",
      );

      validateCoordinates(latitude, longitude);

      const result = await checkCustomerTakeawayAvailability(
        latitude,
        longitude,
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      res.status(isGoogleRoutesDistanceUnavailableError(error) ? 503 : 400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to check takeaway availability",
      });
    }
  };


export const takeawayOutletsController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const latitude = parseRequiredCoordinate(req.query.latitude, "latitude");
      const longitude = parseRequiredCoordinate(req.query.longitude, "longitude");
      validateCoordinates(latitude, longitude);
      const outlets = await getCustomerTakeawayOutlets(latitude, longitude);
      res.status(200).json({ success: true, count: outlets.length, data: outlets });
    } catch (error) {
      res.status(isGoogleRoutesDistanceUnavailableError(error) ? 503 : 400).json({
        success: false,
        message: error instanceof Error ? error.message : "Failed to load Take Away outlets",
      });
    }
  };


export const serviceabilityController =
  async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    try {
      const latitude =
        parseRequiredCoordinate(
          req.query.latitude,
          "latitude",
        );

      const longitude =
        parseRequiredCoordinate(
          req.query.longitude,
          "longitude",
        );

      validateCoordinates(
        latitude,
        longitude,
      );

      const cartValue =
        parseOptionalCartValue(
          req.query.cartValue,
        );

      const result =
        await checkCustomerServiceability(
          latitude,
          longitude,
        );

      const deliveryCharge =
        !result.available
          ? 0
          : cartValue === undefined
            ? 0
            : getCustomerDeliveryCharge(
                result.distanceKm,
                cartValue,
              );

      res.status(200).json({
        success: true,
        data: {
          ...result,
          deliveryRadiusKm:
            getDeliveryRadiusKm(),
          deliveryCharge,
        },
      });
    } catch (error) {
      res.status(isGoogleRoutesDistanceUnavailableError(error) ? 503 : 400).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Failed to check serviceability",
      });
    }
  };

export const confirmLocationController =
  async (
    req: AuthenticatedCustomerRequest,
    res: Response,
  ): Promise<void> => {
    try {
      const customerId =
        getCustomerId(req);

      const body =
        req.body ?? {};

      const latitude =
        parseRequiredCoordinate(
          body.latitude,
          "latitude",
        );

      const longitude =
        parseRequiredCoordinate(
          body.longitude,
          "longitude",
        );

      validateCoordinates(
        latitude,
        longitude,
      );

      const serviceability =
        await checkCustomerServiceability(
          latitude,
          longitude,
        );

      if (
        !serviceability.available
      ) {
        res.status(200).json({
          success: true,
          data: {
            confirmed: false,
            serviceability,
            address: null,
          },
        });

        return;
      }

      const placeId =
        typeof body.placeId === "string"
          ? body.placeId.trim()
          : "";

      let resolvedAddress =
        null;

      if (placeId) {
        const place =
          await getPlaceDetails(
            placeId,
          );

        const coordinateDistance =
          Math.abs(
            place.latitude -
              latitude,
          ) +
          Math.abs(
            place.longitude -
              longitude,
          );

        /*
         * A selected place can be dragged to a different pin.
         * If the actual pin differs materially, reverse-geocode
         * the final pin so the stored address matches the chosen
         * delivery location.
         */
        if (
          coordinateDistance <=
          0.0005
        ) {
          resolvedAddress =
            place;
        }
      }

      if (!resolvedAddress) {
        if (
          isGoogleMapsConfigured()
        ) {
          resolvedAddress =
            await reverseGeocode(
              latitude,
              longitude,
            );
        }
      }

      const fallbackAddress = {
        formattedAddress:
          typeof body.formattedAddress ===
          "string"
            ? body.formattedAddress.trim()
            : "",

        latitude,
        longitude,

        placeId:
          placeId || null,

        pincode:
          typeof body.pincode === "string" &&
          /^\d{6}$/.test(
            body.pincode.trim(),
          )
            ? body.pincode.trim()
            : null,

        city:
          typeof body.city === "string"
            ? body.city.trim() || null
            : null,

        state:
          typeof body.state === "string"
            ? body.state.trim() || null
            : null,

        countryCode:
          typeof body.countryCode ===
            "string"
            ? body.countryCode.trim() || null
            : null,

        components: [],
      };

      res.status(200).json({
        success: true,
        data: {
          confirmed: true,
          customerId,
          coordinates: {
            latitude,
            longitude,
          },
          address:
            resolvedAddress ??
            fallbackAddress,
          serviceability,
          deliveryRadiusKm:
            getDeliveryRadiusKm(),
        },
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to confirm delivery location";

      const status =
        isGoogleRoutesDistanceUnavailableError(error) ||
        message.includes("Google Maps API is not configured")
          ? 503
          : 400;

      res.status(status).json({
        success: false,
        message,
      });
    }
  };