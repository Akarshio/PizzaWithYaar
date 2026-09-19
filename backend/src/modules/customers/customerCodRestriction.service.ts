import crypto from "node:crypto";
import type { ClientSession } from "mongoose";

import CustomerCodRestriction, {
  type CustomerCodRestrictionReason,
} from "./customerCodRestriction.model.js";

export const normalizeCustomerPhone = (
  phone: string,
): string => {
  const normalized = String(
    phone ?? "",
  ).replace(/\D/g, "");

  if (
    normalized.length === 12 &&
    normalized.startsWith("91")
  ) {
    return normalized.slice(2);
  }

  if (normalized.length !== 10) {
    throw new Error(
      "Valid 10-digit Indian phone number is required",
    );
  }

  return normalized;
};

const getIdentityHmacSecret = (): string => {
  const secret =
    process.env.CUSTOMER_IDENTITY_HMAC_SECRET?.trim();

  if (!secret) {
    throw new Error(
      "CUSTOMER_IDENTITY_HMAC_SECRET is not configured",
    );
  }

  return secret;
};

export const getCustomerIdentityHash = (
  phone: string,
): string => {
  const normalizedPhone =
    normalizeCustomerPhone(phone);

  return crypto
    .createHmac(
      "sha256",
      getIdentityHmacSecret(),
    )
    .update(normalizedPhone)
    .digest("hex");
};

export const getCustomerCodRestriction = async (
  phone: string,
  session?: ClientSession,
) => {
  const identityHash =
    getCustomerIdentityHash(phone);

  return CustomerCodRestriction.findOne({
    identityHash,
    status: "active",
  })
    .session(session ?? null)
    .lean();
};

export const hasActiveCustomerCodRestriction =
  async (
    phone: string,
    session?: ClientSession,
  ): Promise<boolean> =>
    Boolean(
      await getCustomerCodRestriction(
        phone,
        session,
      ),
    );

const upsertCustomerCodRestriction = async (
  phone: string,
  reasonCode: CustomerCodRestrictionReason,
  session?: ClientSession,
) => {
  const identityHash =
    getCustomerIdentityHash(phone);

  const now = new Date();

  return CustomerCodRestriction.findOneAndUpdate(
    { identityHash },
    {
      $set: {
        status: "active",
        reasonCode,
        blockedAt: now,
        releasedAt: null,
      },
      $setOnInsert: {
        identityHash,
      },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
      session,
    },
  ).lean();
};

export const blockCustomerCodByPhone = async (
  phone: string,
  reasonCode: CustomerCodRestrictionReason =
    "ADMIN_COD_BLOCK",
  session?: ClientSession,
) =>
  upsertCustomerCodRestriction(
    phone,
    reasonCode,
    session,
  );

export const releaseCustomerCodByPhone = async (
  phone: string,
  session?: ClientSession,
) => {
  const identityHash =
    getCustomerIdentityHash(phone);

  return CustomerCodRestriction.findOneAndUpdate(
    {
      identityHash,
      status: "active",
    },
    {
      $set: {
        status: "released",
        releasedAt: new Date(),
      },
    },
    {
      new: true,
      session,
    },
  ).lean();
};

/*
 * Existing PWY customers already have the legacy
 * cashOnDeliveryEnabled flag. If that flag is false
 * but no separate restriction record exists yet,
 * preserve the existing business rule by creating
 * a minimal identity-based restriction record.
 */
export const ensureLegacyCustomerCodRestriction =
  async (
    phone: string,
    codCurrentlyEnabled: boolean,
    session?: ClientSession,
  ) => {
    const existingRestriction =
      await getCustomerCodRestriction(
        phone,
        session,
      );

    if (
      existingRestriction ||
      codCurrentlyEnabled
    ) {
      return existingRestriction;
    }

    return blockCustomerCodByPhone(
      phone,
      "LEGACY_COD_BLOCK",
      session,
    );
  };


export const resolveCustomerCodEligibility = async (
  phone: string,
  cashOnDeliveryEnabled: boolean,
  session?: ClientSession,
): Promise<{
  enabled: boolean;
  restriction: Awaited<
    ReturnType<typeof getCustomerCodRestriction>
  >;
}> => {
  const activeRestriction =
    await getCustomerCodRestriction(
      phone,
      session,
    );

  if (activeRestriction) {
    return {
      enabled: false,
      restriction: activeRestriction,
    };
  }

  if (!cashOnDeliveryEnabled) {
    const legacyRestriction =
      await blockCustomerCodByPhone(
        phone,
        "LEGACY_COD_BLOCK",
        session,
      );

    return {
      enabled: false,
      restriction: legacyRestriction,
    };
  }

  return {
    enabled: true,
    restriction: null,
  };
};
