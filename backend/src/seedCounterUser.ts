import dotenv from "dotenv";

import {
  connectDB,
} from "./db/connection.js";

import {
  createCounterUser,
} from "./modules/counter/counterAuth.service.js";

dotenv.config();

const seedCounterUser =
  async () => {
    const userId =
      process.env.COUNTER_USER_ID;

    const name =
      process.env.COUNTER_USER_NAME;

    const password =
      process.env.COUNTER_USER_PASSWORD;

    if (
      !userId ||
      !name ||
      !password
    ) {
      throw new Error(
        "COUNTER_USER_ID, COUNTER_USER_NAME and COUNTER_USER_PASSWORD are required"
      );
    }

    await connectDB();

    const user =
      await createCounterUser(
        userId,
        name,
        password
      );

    console.log(
      "Counter user created:",
      {
        id:
          user._id.toString(),
        userId:
          user.userId,
        name:
          user.name,
      }
    );

    process.exit(0);
  };

seedCounterUser()
  .catch((error) => {
    console.error(
      "Counter user seed failed:",
      error
    );

    process.exit(1);
  });
