import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB } from "./db/connection.js";
import { createOrder } from "./modules/orders/order.service.js";

dotenv.config();

const testOrders = [
  {
    itemName: "Fresh Veggie",
    variant: "medium",
    quantity: 1,
    addons: [
      {
        name: "Extra Cheese",
        quantity: 1,
      },
    ],
  },
  {
    itemName: "Farmhouse",
    variant: "big",
    quantity: 1,
  },
  {
    itemName: "Peppy Paneer",
    variant: "medium",
    quantity: 2,
  },
  {
    itemName: "Makhni Paneer Capsicum",
    variant: "regular",
    quantity: 1,
  },
  {
    itemName: "Paneer Capsicum",
    variant: "medium",
    quantity: 1,
  },
  {
    itemName: "Veg Extravaganza",
    variant: "big",
    quantity: 1,
  },
  {
    itemName: "Cheese Corn",
    variant: "medium",
    quantity: 2,
  },
  {
    itemName: "Paneer Onion Capsicum",
    variant: "medium",
    quantity: 1,
  },
  {
    itemName: "Veg Masala Momo",
    variant: "half",
    quantity: 2,
  },
  {
    itemName: "Choco Lava Cake",
    variant: "regular",
    quantity: 2,
  },
];

const seedOrders = async (): Promise<void> => {
  try {
    await connectDB();

    for (const orderInput of testOrders) {
      const order = await createOrder([orderInput]);

      console.log(
        `✅ ${order.orderId} | ₹${order.total} | ${order.paymentStatus} | ${order.orderStatus}`
      );
    }

    console.log("\n✅ 10 test orders created successfully.");

    await mongoose.connection.close();
    process.exit(0);
  } catch (error) {
    console.error("❌ Failed to create test orders:", error);

    await mongoose.connection.close();
    process.exit(1);
  }
};

seedOrders();