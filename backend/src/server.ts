import dotenv from "dotenv";
import app from "./app.js";
import { connectDB } from "./db/connection.js";

dotenv.config();
connectDB();

const PORT =
   Number(process.env.PORT) || 5000;

app.listen(
  PORT,
  "0.0.0.0",
  () => {
    console.log(
      `Server running on port ${PORT}`
    );
  }
);