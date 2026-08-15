import QRCode from "qrcode";

interface GenerateUpiQrInput {
  amount: number;
  orderId: string;
}

export const generateUpiQr = async ({
  amount,
  orderId,
}: GenerateUpiQrInput) => {
  const merchantUpiId = process.env.MERCHANT_UPI_ID;
  const merchantName =
    process.env.MERCHANT_NAME || "Pizza With Yaar";

  if (!merchantUpiId) {
    throw new Error("MERCHANT_UPI_ID is not configured");
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Invalid payment amount");
  }

  if (!orderId) {
    throw new Error("Order ID is required");
  }

  const upiUrl = new URL("upi://pay");

  upiUrl.searchParams.set("pa", merchantUpiId);
  upiUrl.searchParams.set("pn", merchantName);
  upiUrl.searchParams.set("am", amount.toFixed(2));
  upiUrl.searchParams.set("cu", "INR");
  upiUrl.searchParams.set("tr", orderId);

  const qrDataUrl = await QRCode.toDataURL(
    upiUrl.toString(),
    {
      width: 400,
      margin: 2,
      errorCorrectionLevel: "M",
    }
  );

  return {
    orderId,
    amount,
    upiId: merchantUpiId,
    upiUrl: upiUrl.toString(),
    qrDataUrl,
  };
};