import bcrypt from "bcryptjs";

import {
  Order,
} from "../orders/order.model.js";

import {
  Payment,
} from "../payments/payment.model.js";

import {
  AdminUser,
  type AdminRole,
} from "./adminUser.model.js";

import {
  deleteAllAdminSessions,
} from "./adminSession.service.js";


// ============================================================
// CREATE ADMIN USER
// ============================================================

export interface CreateAdminUserInput {

  name: string;

  email: string;

  password: string;

  role: AdminRole;

  outletId?: string | null;
}


export const createAdminUser =
  async (
    data: CreateAdminUserInput
  ) => {

    const name =
      data.name.trim();


    const email =
      data.email
        .trim()
        .toLowerCase();


    if (!name) {

      throw new Error(
        "Name is required"
      );

    }


    if (!email) {

      throw new Error(
        "Email is required"
      );

    }


    if (
      !data.password ||
      data.password.length < 6
    ) {

      throw new Error(
        "Password must be at least 6 characters"
      );

    }


    if (
      data.role !== "owner" &&
      data.role !== "manager"
    ) {

      throw new Error(
        "Invalid admin role"
      );

    }

    const outletId =
      data.outletId?.trim() || null;

    if (
      data.role === "manager" &&
      !outletId
    ) {
      throw new Error(
        "Outlet is required for manager"
      );
    }

    if (
      data.role === "owner" &&
      outletId
    ) {
      throw new Error(
        "Owner cannot be assigned to an outlet"
      );
    }


    const existing =
      await AdminUser.findOne({
        email,
      });


    if (existing) {

      throw new Error(
        "Admin user with this email already exists"
      );

    }


    const passwordHash =
      await bcrypt.hash(
        data.password,
        12
      );


    return await AdminUser.create({

      name,

      email,

      passwordHash,

      role:
        data.role,

      outletId:
        outletId
          ? outletId
          : null,

      active:
        true,

    });

  };


// ============================================================
// FIND ADMIN USER BY EMAIL
// ============================================================

export const findAdminByEmail =
  async (
    email: string
  ) => {

    return await AdminUser.findOne({

      email:
        email
          .trim()
          .toLowerCase(),

    });

  };


// ============================================================
// VERIFY PASSWORD
// ============================================================

export const verifyAdminPassword =
  async (
    password: string,
    passwordHash: string
  ): Promise<boolean> => {

    return await bcrypt.compare(
      password,
      passwordHash
    );

  };


// ============================================================
// GET ADMIN BY ID
// ============================================================

export const getAdminById =
  async (
    id: string
  ) => {

    return await AdminUser.findById(
      id
    );

  };


// ============================================================
// GET ALL ADMIN USERS
// ============================================================

export const getAllAdminUsers =
  async () => {

    return await AdminUser.find({})
      .select(
        "-passwordHash"
      )
      .sort({
        createdAt: -1,
      });

  };


// ============================================================
// UPDATE ACTIVE STATUS
//
// IMPORTANT:
//
// When an admin becomes inactive,
// all existing sessions are deleted immediately.
//
// So an already logged-in manager/owner cannot continue
// using an old session.
// ============================================================

export const setAdminUserStatus =
  async (
    id: string,
    active: boolean
  ) => {

    const admin =
      await AdminUser.findByIdAndUpdate(

        id,

        {
          $set: {
            active,
          },
        },

        {
          new: true,

          runValidators: true,
        }

      ).select(
        "-passwordHash"
      );


    if (!admin) {

      throw new Error(
        "Admin user not found"
      );

    }


    // ========================================================
    // DEACTIVATION
    // ========================================================

    if (!active) {

      await deleteAllAdminSessions(
        admin._id.toString()
      );

    }


    return admin;

  };


// ============================================================
// UPDATE ROLE
//
// We also invalidate all sessions when role changes.
//
// Example:
//
// manager -> owner
// owner -> manager
//
// Old sessions are removed and the user must login again.
// ============================================================

export const updateAdminRole =
  async (
    id: string,
    role: AdminRole,
    outletId?: string | null
  ) => {

    const normalizedOutletId =
      outletId?.trim() || null;

    if (
      role !== "owner" &&
      role !== "manager"
    ) {
      throw new Error(
        "Invalid admin role"
      );
    }

    if (
      role === "manager" &&
      !normalizedOutletId
    ) {
      throw new Error(
        "Outlet is required for manager"
      );
    }

    if (
      role === "owner" &&
      normalizedOutletId
    ) {
      throw new Error(
        "Owner cannot be assigned to an outlet"
      );
    }

    const admin =
      await AdminUser.findByIdAndUpdate(
        id,
        {
          $set: {
            role,

            outletId:
              normalizedOutletId,
          },
        },
        {
          new: true,
          runValidators: true,
        }
      ).select(
        "-passwordHash"
      );

    if (!admin) {
      throw new Error(
        "Admin user not found"
      );
    }

    await deleteAllAdminSessions(
      admin._id.toString()
    );

    return admin;
  };


// ============================================================
// CHANGE ADMIN PASSWORD
//
// All existing sessions are invalidated.
//
// After password change the admin must login again.
// ============================================================

export const changeAdminPassword =
  async (
    id: string,
    currentPassword: string,
    newPassword: string
  ) => {

    if (
      !currentPassword
    ) {

      throw new Error(
        "Current password is required"
      );

    }


    if (
      !newPassword ||
      newPassword.length < 6
    ) {

      throw new Error(
        "New password must be at least 6 characters"
      );

    }


    if (
      currentPassword ===
      newPassword
    ) {

      throw new Error(
        "New password must be different from current password"
      );

    }


    const admin =
      await AdminUser.findById(
        id
      );


    if (!admin) {

      throw new Error(
        "Admin user not found"
      );

    }


    if (!admin.active) {

      throw new Error(
        "Admin account is inactive"
      );

    }


    const valid =
      await bcrypt.compare(
        currentPassword,
        admin.passwordHash
      );


    if (!valid) {

      throw new Error(
        "Current password is incorrect"
      );

    }


    const passwordHash =
      await bcrypt.hash(
        newPassword,
        12
      );


    admin.passwordHash =
      passwordHash;


    await admin.save();


    // ========================================================
    // INVALIDATE ALL OLD SESSIONS
    // ========================================================

    await deleteAllAdminSessions(
      admin._id.toString()
    );


    return {

      id:
        admin._id.toString(),

      name:
        admin.name,

      email:
        admin.email,

      role:
        admin.role,

      active:
        admin.active,

    };

  };


// ============================================================
// SALES REPORT
// ============================================================

export type SalesPeriod =
  | "today"
  | "7days"
  | "30days"
  | "all";


// ============================================================
// SALES START DATE
// ============================================================

const getSalesStartDate =
  (
    period: SalesPeriod
  ): Date | null => {

    const now =
      new Date();


    if (
      period === "all"
    ) {

      return null;

    }


    if (
      period === "today"
    ) {

      return new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
      );

    }


    const days =
      period === "7days"
        ? 6
        : 29;


    const start =
      new Date(now);


    start.setDate(
      start.getDate() -
      days
    );


    start.setHours(
      0,
      0,
      0,
      0
    );


    return start;

  };


// ============================================================
// GET SALES REPORT
// ============================================================
//
// SALES PERIOD BASIS
// ------------------
// Financial sales are dated by Payment.paidAt, i.e. the exact
// moment the payment was confirmed as paid. Order.createdAt is
// still used for pending/cancelled operational counters because
// those payments do not have a paidAt timestamp.
// ============================================================

export const getSalesReport =
  async (
    period: SalesPeriod,
    outletId?: string | null
  ) => {

    const startDate =
      getSalesStartDate(period);

    const orderQuery: {
      createdAt?: {
        $gte: Date;
      };

      outletId?: string | null;
    } = {};

    if (startDate) {
      orderQuery.createdAt = {
        $gte: startDate,
      };
    }

    if (outletId) {
      orderQuery.outletId = outletId;
    }

    // --------------------------------------------------------
    // OPERATIONAL ORDER COUNTERS
    // --------------------------------------------------------
    // These remain based on order creation time for pending /
    // cancelled orders because there is no payment-confirmation
    // timestamp for them.
    // --------------------------------------------------------

    const orders =
      await Order.find(
        orderQuery
      ).sort({
        createdAt: -1,
      });

    const pendingPayments =
      orders.filter(
        (order) =>
          order.paymentStatus ===
          "pending"
      );

    const cancelledOrders =
      orders.filter(
        (order) =>
          order.orderStatus ===
          "cancelled"
      );

    // --------------------------------------------------------
    // PAID SALES — PAYMENT CONFIRMATION TIME
    // --------------------------------------------------------

    const paymentQuery: {
      status: "paid";
      paidAt?: {
        $gte: Date;
      };
      outletId?: string | null;
    } = {
      status: "paid",
    };

    if (startDate) {
      paymentQuery.paidAt = {
        $gte: startDate,
      };
    }

    if (outletId) {
      paymentQuery.outletId = outletId;
    }

    const paidPayments =
      await Payment.find(
        paymentQuery
      ).sort({
        paidAt: -1,
      });

    const paidOrderIds =
      paidPayments.map(
        (payment) => payment.orderId
      );

    const paidOrders =
      paidOrderIds.length > 0
        ? await Order.find({
            _id: {
              $in: paidOrderIds,
            },
            ...(outletId
              ? { outletId }
              : {}),
          })
        : [];

    const paidOrderById =
      new Map(
        paidOrders.map(
          (order) => [
            order._id.toString(),
            order,
          ]
        )
      );

    const revenue =
      paidPayments.reduce(
        (total, payment) =>
          total + payment.amount,
        0
      );

    const averageOrderValue =
      paidPayments.length > 0
        ? revenue /
          paidPayments.length
        : 0;

    const discountGiven =
      paidPayments.reduce(
        (total, payment) => {
          const order =
            paidOrderById.get(
              payment.orderId.toString()
            );

          return total +
            (order?.discount ?? 0);
        },
        0
      );

    // --------------------------------------------------------
    // PAYMENT BREAKDOWN — ALSO BASED ON paidAt
    // --------------------------------------------------------

    const cashPayments =
      paidPayments.filter(
        (payment) =>
          payment.method === "cash"
      );

    const upiPayments =
      paidPayments.filter(
        (payment) =>
          payment.method === "upi"
      );

    const cashSales =
      cashPayments.reduce(
        (total, payment) =>
          total + payment.amount,
        0
      );

    const upiSales =
      upiPayments.reduce(
        (total, payment) =>
          total + payment.amount,
        0
      );

    // --------------------------------------------------------
    // DAILY SALES — PAYMENT CONFIRMATION DATE
    // --------------------------------------------------------

    const dailySales =
      new Map<string, number>();

    for (
      const payment of paidPayments
    ) {
      if (!payment.paidAt) {
        continue;
      }

      const date =
        new Date(payment.paidAt);

      const key =
        date
          .toISOString()
          .slice(0, 10);

      dailySales.set(
        key,
        (dailySales.get(key) ?? 0) +
          payment.amount
      );
    }

    return {
      period,

      // Historical operational count remains based on orders
      // created in the selected range.
      totalOrders:
        orders.length,

      paidOrders:
        paidPayments.length,

      pendingPayments:
        pendingPayments.length,

      cancelledOrders:
        cancelledOrders.length,

      revenue,

      averageOrderValue,

      discountGiven,

      cashSales,

      upiSales,

      cashOrders:
        cashPayments.length,

      upiOrders:
        upiPayments.length,

      dailySales:
        Array.from(
          dailySales.entries()
        )
          .sort(
            (
              [a],
              [b]
            ) =>
              b.localeCompare(a)
          )
          .map(
            (
              [date, sales]
            ) => ({
              date,
              sales,
            })
          ),
    };
  };
