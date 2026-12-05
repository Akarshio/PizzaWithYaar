import dotenv from "dotenv";
import app from "./app.js";
import { connectDB } from "./db/connection.js";
import { startPaymentAttemptReconciliationWorker } from "./modules/payments/payment-attempt.worker.js";
import { ensurePaymentAttemptIndexes } from "./modules/payments/payment-attempt.service.js";
import { ensureOtpRequestSessionIndex } from "./modules/customers/customerSession.model.js";

dotenv.config();

const PORT = Number(process.env.PORT) || 5000;

const startServer = async () => {
  await connectDB();
  await ensurePaymentAttemptIndexes();
  await ensureOtpRequestSessionIndex();
  startPaymentAttemptReconciliationWorker();

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
};

void startServer().catch((error) => {
  console.error("Backend startup initialization failed:", error);
  process.exit(1);
});
