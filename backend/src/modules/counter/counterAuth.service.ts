import bcrypt from "bcryptjs";
import crypto from "crypto";
import mongoose from "mongoose";

import { CounterUser } from "./counterUser.model.js";
import { CounterSession } from "./counterSession.model.js";

const SESSION_DURATION =
  24 * 60 * 60 * 1000;

const normalizeUserId =
  (userId: string): string =>
    userId.trim().toLowerCase();

export const createCounterUser =
  async (
    userId: string,
    name: string,
    password: string,
    outletId: string
  ) => {
    const normalizedUserId =
      normalizeUserId(userId);

    const cleanName =
      name.trim();

    if (!normalizedUserId) {
      throw new Error("Counter user ID is required");
    }

    if (!cleanName) {
      throw new Error("Counter user name is required");
    }

    if (!outletId || !outletId.trim()) {
      throw new Error("Outlet ID is required");
    }

    if (!password || password.length < 6) {
      throw new Error(
        "Counter password must be at least 6 characters"
      );
    }

    const existing =
      await CounterUser.findOne({
        userId: normalizedUserId,
      });

    if (existing) {
      throw new Error(
        "Counter user with this user ID already exists"
      );
    }

    const passwordHash =
      await bcrypt.hash(password, 12);

    return CounterUser.create({
      userId: normalizedUserId,
      name: cleanName,
      passwordHash,
      outletId,
      active: true,
    });
  };

export const findCounterUserByUserId =
  async (userId: string) =>
    CounterUser.findOne({
      userId: normalizeUserId(userId),
    });

export const getCounterUserById =
  async (id: string) =>
    CounterUser.findById(id);

export const verifyCounterPassword =
  async (
    password: string,
    passwordHash: string
  ): Promise<boolean> =>
    bcrypt.compare(password, passwordHash);

export const createCounterSession =
  async (
    counterUserId: string,
    outletId: string
  ) => {
    const sessionId =
      crypto.randomBytes(32).toString("hex");

    const expiresAt =
      new Date(
        Date.now() + SESSION_DURATION
      );

    return CounterSession.create({
      sessionId,
      counterUserId,
      outletId,
      expiresAt,
    });
  };

export const getCounterSession =
  async (sessionId: string) => {
    if (!sessionId || !sessionId.trim()) {
      return null;
    }

    return CounterSession.findOne({
      sessionId: sessionId.trim(),
      expiresAt: { $gt: new Date() },
    });
  };

export const deleteCounterSession =
  async (sessionId: string) => {
    if (!sessionId || !sessionId.trim()) {
      return null;
    }

    return CounterSession.deleteOne({
      sessionId: sessionId.trim(),
    });
  };

export const deleteAllCounterSessions =
  async (counterUserId: string) =>
    CounterSession.deleteMany({
      counterUserId,
    });

export const changeCounterPassword =
  async (
    counterUserId: string,
    newPassword: string
  ) => {
    if (!newPassword || newPassword.length < 6) {
      throw new Error(
        "New counter password must be at least 6 characters"
      );
    }

    const counterUser =
      await CounterUser.findById(counterUserId);

    if (!counterUser) {
      throw new Error("Counter user not found");
    }

    const passwordHash =
      await bcrypt.hash(newPassword, 12);

    counterUser.passwordHash = passwordHash;
    await counterUser.save();

    await deleteAllCounterSessions(
      counterUser._id.toString()
    );

    return {
      id: counterUser._id.toString(),
      userId: counterUser.userId,
      name: counterUser.name,
      outletId: counterUser.outletId.toString(),
      active: counterUser.active,
    };
  };

export const getAllCounterUsers =
  async () =>
    CounterUser.find({})
      .select("-passwordHash")
      .sort({
        createdAt: -1,
      });

export const setCounterUserStatus =
  async (
    counterUserId: string,
    active: boolean
  ) => {
    const counterUser =
      await CounterUser.findByIdAndUpdate(
        counterUserId,
        {
          $set: {
            active,
          },
        },
        {
          new: true,
          runValidators: true,
        }
      ).select("-passwordHash");

    if (!counterUser) {
      throw new Error(
        "Counter user not found"
      );
    }

    if (!active) {
      await deleteAllCounterSessions(
        counterUser._id.toString()
      );
    }

    return {
      id: counterUser._id.toString(),
      userId: counterUser.userId,
      name: counterUser.name,
      outletId: counterUser.outletId.toString(),
      active: counterUser.active,
    };
  };

export const getCounterPublicUser =
  (counterUser: {
    _id: mongoose.Types.ObjectId;
    userId: string;
    name: string;
    outletId: mongoose.Types.ObjectId;
    active: boolean;
  }) => ({
    id: counterUser._id.toString(),
    userId: counterUser.userId,
    name: counterUser.name,
    outletId: counterUser.outletId.toString(),
    active: counterUser.active,
  });
