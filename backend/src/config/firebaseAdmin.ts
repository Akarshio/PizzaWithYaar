import fs from "node:fs";

import {
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app";

import {
  getMessaging,
} from "firebase-admin/messaging";

const SERVICE_ACCOUNT_PATH =
  "/etc/secrets/pwyrestaurantapp-firebase-adminsdk-fbsvc-6493c28388.json";

export const getFirebaseMessaging = () => {
  if (
    !fs.existsSync(
      SERVICE_ACCOUNT_PATH,
    )
  ) {
    throw new Error(
      `[Firebase] Service account file not found: ${SERVICE_ACCOUNT_PATH}`,
    );
  }

  const serviceAccount =
    JSON.parse(
      fs.readFileSync(
        SERVICE_ACCOUNT_PATH,
        "utf8",
      ),
    );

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