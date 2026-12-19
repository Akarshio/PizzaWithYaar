import test from "node:test";
import assert from "node:assert/strict";
import {
  assertPhoneNumberOfferDeviceHmacConfigured,
  hashPhoneNumberOfferAndroidId,
  isPhoneNumberOfferDeviceHmacConfigured,
  compareCustomerSessionDeviceIdentity,
  getVerifiedCustomerSessionDeviceIdentityHash,
} from "../phoneNumberOfferDeviceIdentity.js";
import { PhoneNumberOfferDeviceUsage } from "../../phone-number-offers/phone-number-offer-device-usage.model.js";
import { PhoneNumberOffer } from "../../phone-number-offers/phone-number-offer.model.js";
import CustomerSession from "../customerSession.model.js";

test("Android device identity is validated and HMAC-hashed deterministically", () => {
  const previousSecret = process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET;
  process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET = "test-device-secret-0123456789abcdef";
  try {
    assert.equal(isPhoneNumberOfferDeviceHmacConfigured(), true);
    assertPhoneNumberOfferDeviceHmacConfigured();

    const first = hashPhoneNumberOfferAndroidId("0123456789abcdef");
    const normalized = hashPhoneNumberOfferAndroidId("  0123456789ABCDEF  ");
    const secondDevice = hashPhoneNumberOfferAndroidId("1123456789abcdef");

    assert.match(first ?? "", /^[a-f0-9]{64}$/);
    assert.equal(first, normalized, "case and whitespace normalization must be stable");
    assert.notEqual(first, secondDevice, "different Android IDs must produce different hashes");
    assert.throws(() => hashPhoneNumberOfferAndroidId("pwy-customer-device"), /invalid/i);
  } finally {
    if (previousSecret === undefined) delete process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET;
    else process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET = previousSecret;
  }
});

test("missing HMAC secret never falls back to storing a raw Android ID", () => {
  const previousSecret = process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET;
  delete process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET;
  try {
    assert.equal(isPhoneNumberOfferDeviceHmacConfigured(), false);
    assert.equal(hashPhoneNumberOfferAndroidId("0123456789abcdef"), null);
    assert.throws(() => assertPhoneNumberOfferDeviceHmacConfigured(), /PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET/);
  } finally {
    if (previousSecret === undefined) delete process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET;
    else process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET = previousSecret;
  }
});

test("device usage has a unique compound index per offer and Android device", () => {
  const indexes = PhoneNumberOfferDeviceUsage.schema.indexes();
  const deviceIndex = indexes.find(([keys]) =>
    keys.offerId === 1 && keys.deviceIdentityHash === 1,
  );
  assert.ok(deviceIndex, "offerId + deviceIdentityHash index must exist");
  assert.equal(deviceIndex?.[1]?.unique, true);
  assert.equal(deviceIndex?.[1]?.name, "phone_offer_device_usage_unique");
});

test("legacy Phone Number Offers default device restriction to OFF", () => {
  const path = PhoneNumberOffer.schema.path("deviceRedemptionRestriction");
  assert.ok(path);
  assert.equal(path?.options.default, false);
});


test("the same Android identity stays stable across phone numbers and customer accounts", () => {
  const previousSecret = process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET;
  process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET = "test-device-secret-0123456789abcdef";
  try {
    const deviceForAccountA = hashPhoneNumberOfferAndroidId("0123456789abcdef");
    const deviceForAccountB = hashPhoneNumberOfferAndroidId("0123456789abcdef");
    assert.equal(deviceForAccountA, deviceForAccountB);
  } finally {
    if (previousSecret === undefined) delete process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET;
    else process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET = previousSecret;
  }
});

test("raw Android IDs are not schema fields in sessions or device redemption records", () => {
  assert.equal(CustomerSession.schema.path("androidId"), undefined);
  assert.equal(PhoneNumberOfferDeviceUsage.schema.path("androidId"), undefined);
  assert.ok(CustomerSession.schema.path("deviceIdentityHash"));
  assert.ok(PhoneNumberOfferDeviceUsage.schema.path("deviceIdentityHash"));
});


test("legacy sessions without a device hash can bind on first updated-app refresh", () => {
  const deviceHash = "a".repeat(64);
  assert.equal(compareCustomerSessionDeviceIdentity(null, deviceHash), "bind");
});

test("matching bound device identity is accepted and a different one is rejected", () => {
  const originalHash = "a".repeat(64);
  assert.equal(compareCustomerSessionDeviceIdentity(originalHash, originalHash), "match");
  assert.equal(compareCustomerSessionDeviceIdentity(originalHash, "b".repeat(64)), "mismatch");
});

test("temporarily unavailable device identity is not a mismatch", () => {
  assert.equal(compareCustomerSessionDeviceIdentity("a".repeat(64), null), "unverifiable");
});

test("an explicitly unverified refresh fails closed for restricted offers", () => {
  assert.equal(
    getVerifiedCustomerSessionDeviceIdentityHash({
      deviceIdentityHash: "a".repeat(64),
      deviceIdentityVerifiedAt: null,
    }),
    null,
  );
});

test("older bound sessions without a verification marker remain backward compatible", () => {
  const legacyHash = "a".repeat(64);
  assert.equal(
    getVerifiedCustomerSessionDeviceIdentityHash({ deviceIdentityHash: legacyHash }),
    legacyHash,
  );
});
