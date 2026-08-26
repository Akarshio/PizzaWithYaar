import fs from "node:fs";

import {
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app";

import {
  getMessaging,
} from "firebase-admin/messaging";

const RENDER_SECRET_PATH =
  "/etc/secrets/pwyrestaurantapp-firebase-adminsdk-fbsvc-6493c28388.json";

const LOCAL_SECRET_PATH =
  "firebase-service-account.local.json";

const getServiceAccount = () => {
  const secretPath =
    fs.existsSync(RENDER_SECRET_PATH)
      ? RENDER_SECRET_PATH
      : LOCAL_SECRET_PATH;

  if (!fs.existsSync(secretPath)) {
    throw new Error(
      `[Firebase] Service account file not found: ${secretPath}`,
    );
  }

  return JSON.parse(
    fs.readFileSync(
      secretPath,
      "utf8",
    ),
  );
};

export const getFirebaseMessaging = () => {
  const serviceAccount =
    getServiceAccount();

  const firebaseApp =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          credential: cert(
            serviceAccount,
          ),
        });

  return getMessaging(
    firebaseApp,
  );
};