import "dotenv/config";
import mongoose from "mongoose";
import { Outlet } from "../outlets/outlet.model.js";
import { Offer } from "./offer.model.js";

const run = async () => {
  try {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not configured");
    if (!uri.includes("pizza-with-yaar-staging")) throw new Error("SAFETY STOP: expected staging database");
    await mongoose.connect(uri);
    const outlet = await Outlet.findOne({ code: "MAIN", active: true }).select("_id");
    if (!outlet) throw new Error("MAIN outlet not found");
    const result = await Offer.updateMany(
      { $or: [{ outletId: { $exists: false } }, { outletId: null }] },
      { $set: { outletId: outlet._id } }
    );
    const remaining = await Offer.countDocuments({ $or: [{ outletId: { $exists: false } }, { outletId: null }] });
    console.log(`MAIN outlet: ${outlet._id}`);
    console.log(`Offers assigned to MAIN: ${result.modifiedCount}`);
    console.log(`Offers still without outletId: ${remaining}`);
    if (remaining > 0) throw new Error("Migration verification failed");
    console.log("STAGING OFFER MIGRATION SUCCESSFUL");
  } catch (error) { console.error("STAGING OFFER MIGRATION FAILED:", error); process.exitCode = 1; }
  finally { await mongoose.disconnect(); }
};
run();
