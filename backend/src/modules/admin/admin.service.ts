import bcrypt from "bcryptjs";

import {
  Order,
} from "../orders/order.model.js";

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

export const getSalesReport =
  async (
    period: SalesPeriod,
    outletId?: string | null
  ) => {

    const startDate =
      getSalesStartDate(
        period
      );


    const query: {
      createdAt?: {
        $gte: Date;
      };

      outletId?: string | null;
    } = {};


    if (startDate) {

      query.createdAt = {
        $gte: startDate,
      };

    }

    if (outletId) {
      query.outletId = outletId;
    }


    const orders =
      await Order.find(
        query
      )
        .sort({
          createdAt: -1,
        });


    const paidOrders =
      orders.filter(
        (order) =>
          order.paymentStatus ===
          "paid"
      );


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


    const revenue =
      paidOrders.reduce(
        (
          total,
          order
        ) =>
          total +
          order.total,
        0
      );


    const discountGiven =
      orders.reduce(
        (
          total,
          order
        ) =>
          total +
          order.discount,
        0
      );


    const averageOrderValue =
      paidOrders.length > 0
        ? revenue /
          paidOrders.length
        : 0;

    const cashOrders = paidOrders.filter(
      (order) => order.paymentMethod === "cash"
    );

    const upiOrders = paidOrders.filter(
      (order) => order.paymentMethod === "upi"
    );

    const cashSales = cashOrders.reduce(
      (total, order) => total + order.total,
      0
    );

    const upiSales = upiOrders.reduce(
      (total, order) => total + order.total,
      0
    );


    const dailySales =
      new Map<
        string,
        number
      >();


    for (
      const order of paidOrders
    ) {

      const date =
        new Date(
          order.createdAt
        );


      const key =
        date
          .toISOString()
          .slice(
            0,
            10
          );


      dailySales.set(

        key,

        (
          dailySales.get(
            key
          ) ?? 0
        ) +
        order.total

      );

    }


    return {

      period,

      totalOrders:
        orders.length,

      paidOrders:
        paidOrders.length,

      pendingPayments:
        pendingPayments.length,

      cancelledOrders:
        cancelledOrders.length,

      revenue,

      averageOrderValue,

      discountGiven,

      cashSales,

      upiSales,

      cashOrders: cashOrders.length,

      upiOrders: upiOrders.length,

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


