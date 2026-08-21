import { randomUUID } from "crypto";

import {
  AgentSession,
  IAgentCartItem,
} from "./agentSession.model.js";


// ============================================================
// CREATE SESSION
// ============================================================

export const createSession = async (
  outletId: string
) => {
  const session =
    await AgentSession.create({
      sessionId: randomUUID(),
      outletId,
      items: [],
      messages: [],
      status: "active",
    });

  return session;
};


// ============================================================
// GET ACTIVE SESSION
// ============================================================

export const getSession = async (
  sessionId: string
) => {
  const session =
    await AgentSession.findOne({
      sessionId,
      status: "active",
    });

  if (!session) {
    throw new Error(
      "Active agent session not found"
    );
  }

  return session;
};


// ============================================================
// GET SESSION - ANY STATUS
// ============================================================

export const getSessionById = async (
  sessionId: string
) => {
  const session =
    await AgentSession.findOne({
      sessionId,
    });

  if (!session) {
    throw new Error(
      "Agent session not found"
    );
  }

  return session;
};


// ============================================================
// GET ACTIVE SESSION
// ============================================================

export const getActiveSession = async (
  outletId: string
) => {
  return await AgentSession.findOne({
    outletId,
    status: "active",
  }).sort({
    createdAt: -1,
  });
};


// ============================================================
// GET OR CREATE ACTIVE SESSION
// ============================================================

export const getOrCreateActiveSession =
  async (outletId: string) => {
    const existingSession =
      await getActiveSession(outletId);

    if (existingSession) {
      return existingSession;
    }

    return await createSession(outletId);
  };


// ============================================================
// ADD CONVERSATION MESSAGE
//
// User message:
//   MUST belong to active session.
//
// Assistant message:
//   Can be saved after session is completed,
//   because payment confirmation can complete
//   the session before Gemini generates its final reply.
// ============================================================

export const addConversationMessage = async (
  sessionId: string,
  role: "user" | "assistant",
  text: string
) => {
  if (!text.trim()) {
    throw new Error(
      "Conversation message cannot be empty"
    );
  }

  const session =
    role === "user"
      ? await getSession(sessionId)
      : await getSessionById(sessionId);

  session.messages.push({
    role,
    text: text.trim(),
    createdAt: new Date(),
  });

  // Keep only the latest 30 messages.
  if (session.messages.length > 30) {
    session.messages =
      session.messages.slice(-30);
  }

  await session.save();

  return session;
};


// ============================================================
// UPDATE CART
// ============================================================

export const updateSessionCart = async (
  sessionId: string,
  items: IAgentCartItem[],
  lastTotal?: number
) => {
  const session =
    await getSession(sessionId);

  session.items = items;

  if (
    lastTotal !== undefined
  ) {
    session.lastTotal = lastTotal;
  }

  await session.save();

  return session;
};


// ============================================================
// COMPLETE SESSION
// ============================================================

export const completeSession = async (
  sessionId: string
) => {
  const session =
    await getSession(sessionId);

  session.status = "completed";

  await session.save();

  return session;
};


// ============================================================
// CANCEL SESSION
// ============================================================

export const cancelSession = async (
  sessionId: string
) => {
  const session =
    await getSession(sessionId);

  session.status = "cancelled";

  await session.save();

  return session;
};