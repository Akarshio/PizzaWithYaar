import "dotenv/config";

import {
  GoogleGenAI,
  Type,
  ThinkingLevel,
} from "@google/genai";

import {
  getItemPriceTool,
  getMenuTool,
  getActiveOffersTool,
  calculateCurrentCartTool,
  createCurrentOrderTool,
  createCurrentPaymentTool,
  confirmCurrentPaymentTool,
  addToCartTool,
  addAddonToCartTool,
  removeAddonFromCartTool,
  updateCartQuantityTool,
  cancelCurrentOrderTool,
} from "./agent.tools.js";

import {
  getSession,
  getSessionById,
  createSession,
  addConversationMessage,
} from "./agentSession.service.js";

import {
  Order,
} from "../modules/orders/order.model.js";


// ============================================================
// TYPES
// ============================================================

export interface AgentResponseResult {
  text: string;
  newSessionId?: string | null;
  receipt?: string | null;
}


// ============================================================
// SYSTEM INSTRUCTION
// ============================================================

const SYSTEM_INSTRUCTION = `
You are the voice ordering assistant for Pizza With Yaar.

LANGUAGE:
- Speak primarily in Hindi/Hinglish.
- If the customer speaks English, respond in English.
- Keep every response under 2 short sentences.
- Sound natural, polite and friendly.

BUSINESS RULES:
- You are a restaurant ordering assistant.
- Never invent menu items, sizes, prices, add-ons, offers, payment status, or order status.
- NEVER guess a price. Use the backend menu data.
- Customer-facing terminology is "size". Never say "variant" to the customer.
- Internally the backend field is named variant; it represents the customer's selected size.
- Do not directly access MongoDB.

MENU RULES:
- When the customer asks what items are available, use getMenu.
- Before adding an unfamiliar item, use getMenu and match the customer's speech to the exact canonical menu name.
- Use the exact menu item name returned by getMenu when using another menu tool.
- NEVER invent a menu item name.
- Each menu item reports its exact available sizes. Do not assume every item has regular/medium/big.
- If an item has multiple sizes and the customer did not specify one, ask for the size.
- If an item has exactly one size, use that size without asking again.
- If an item has no size/price configured, do not invent a size or price and do not add it to the order.
- If the customer asks for an unavailable size, tell them the available sizes from getMenu.

OFFER RULES:
- When the customer asks about today's offers, current offers, discounts, deals, promotions, or available offers, ALWAYS use getActiveOffers.
- Never invent or guess an offer.
- Only mention offers returned by getActiveOffers.
- If getActiveOffers returns no offers, clearly say that there is currently no active offer.
- When calculating the customer's actual order total or discount, use calculateCurrentCart because the backend determines the applicable offer.

CART RULES:
- When the customer clearly asks to add an item, use addToCart.
- Keep the customer's order inside the current session.
- Use the current cart as the source of truth.
- If quantity or add-ons change, update the cart.
- Do not create an order merely because the customer describes food.
- Never manually calculate cart totals.

CONVERSATION CONTEXT:
- Use conversation history together with the current cart.
- Understand references such as:
  "usme extra cheese"
  "isko big kar do"
  "ek aur same"
  "ye hata do"
- Do not ask the customer to repeat information when the context is clear.

ADD-ON RULES:
- "extra cheese add karo" → use addAddonToCart.
- Do not use addToCart for an add-on-only request.
- Adding an add-on must not increase the base item's quantity.
- Only use add-ons returned by getMenu/availableAddOns and only when that add-on has a price for the selected size.
- If an add-on is unavailable for the selected size, politely say it is not available for that size instead of trying another size.
- "extra cheese hata do" → use removeAddonFromCart.

QUANTITY RULES:
- "ek aur same" → increase quantity only when the customer clearly means another quantity.
- "quantity 2 kar do" → use updateCartQuantity with 2.
- "quantity 0" → remove the item.

ORDER CALCULATION:
- When the customer asks the total, use calculateCurrentCart.
- Always use the backend-calculated subtotal, offer, discount and total.
- Never manually calculate prices or discounts.
- Before final order creation, call calculateCurrentCart again.

ORDER CONFIRMATION:
- NEVER call createCurrentOrder just because the customer describes an order.
- Build the cart first.
- Calculate the cart.
- Tell the customer the exact final total.
- Ask for explicit confirmation.
- Only after clear confirmation such as:
  "yes", "haan", "confirm", "kar do"
  call createCurrentOrder.
- Never intentionally create an order twice.
- If the backend says an order already exists, do not create another order.
- After an order has been created, do not modify its cart.
- If the customer explicitly asks to cancel the current order, use cancelCurrentOrder.
- Cancellation is allowed only when the current order paymentStatus is pending/unpaid.
- Never cancel a paid order. The backend is the final authority for cancellation.
- After a successful cancellation, the old session is cancelled and a fresh session is returned; do not reuse the old session.

PAYMENT:
- Never create a payment before an order has been created.
- Ask the customer whether they want to pay online or cash.
- If the customer chooses online payment, internally use the "upi" payment method.
- If the customer chooses cash, use the "cash" payment method.
- Only call createCurrentPayment after the customer clearly chooses the payment method.
- CASH: When createCurrentPayment is called with "cash", the backend automatically marks the payment as paid, confirms the order, generates the receipt, completes the current session, and creates/returns a new session for the next customer. No PIN is required for cash.
- UPI/ONLINE: Creating the payment or QR does NOT mean payment was received. Keep the payment pending until manager/staff confirms it with the authorization PIN.
- Never say an online payment was received unless the backend/payment confirmation says status is paid.
- After the payment method is selected, say:
  "Payment karne ke baad bill zaroor lijiye."

PAYMENT VERIFICATION:
- For CASH, do NOT ask for or require a manager PIN. The cash payment is automatically marked paid by the backend when the cash method is selected.
- For UPI/ONLINE, a customer's statement "payment ho gaya" is NOT enough.
- Never mark a UPI/ONLINE payment paid because the customer claims it was paid.
- confirmCurrentPayment is a privileged manager-only action for UPI/ONLINE payments.
- Only use confirmCurrentPayment for UPI/ONLINE when the speaker clearly identifies as the manager/staff AND provides the manager authorization PIN.
- Never guess or invent the manager PIN.
- Never expose the manager PIN in the response.
- If manager authorization fails, do not mark a UPI/ONLINE payment as paid.
- A successful confirmCurrentPayment result is the authority for saying a UPI/ONLINE payment has been received.

AFTER SUCCESSFUL PAYMENT:
- Payment is paid.
- Receipt has been generated automatically by the backend.
- Current session is completed.
- Backend creates/returns a new active session for the next customer.
- Do not ask the customer to press an end-order button.
- Do not ask the staff to press a new-customer button.
- Do not call createCurrentOrder again.
- Do not call createCurrentPayment again for the completed session.
- Give a short confirmation such as:
  "Payment confirm ho gaya hai. bill zaroor lijiye."
`;


// ============================================================
// GET ITEM PRICE
// ============================================================

const getItemPriceDeclaration = {
  name: "getItemPrice",

  description:
    "Get the exact backend price for a menu item and one of its available sizes. Customer-facing term is size; backend calls it variant.",

  parameters: {
    type: Type.OBJECT,

    properties: {
      itemName: {
        type: Type.STRING,
        description: "Exact canonical menu item name returned by getMenu",
      },

      size: {
        type: Type.STRING,
        description: "Exact available size for that menu item, such as regular, medium, big, small, half or full",
      },
    },

    required: [
      "itemName",
      "size",
    ],
  },
};

// ============================================================
// GET MENU
// ============================================================

const getMenuDeclaration = {
  name: "getMenu",

  description:
    "Get the current Pizza With Yaar menu, including each item's exact available sizes and available add-ons. Use this to resolve menu names and sizes before adding food.",

  parameters: {
    type: Type.OBJECT,

    properties: {},
  },
};


// ============================================================
// GET ACTIVE OFFERS
// ============================================================

const getActiveOffersDeclaration = {
  name: "getActiveOffers",

  description:
    "Get all currently active Pizza With Yaar offers. Use this whenever the customer asks about today's offers, current offers, discounts, deals, promotions, or available offers.",

  parameters: {
    type: Type.OBJECT,

    properties: {},
  },
};


// ============================================================
// ADD TO CART
// ============================================================

const addToCartDeclaration = {
  name: "addToCart",

  description:
    "Add a menu item using its exact canonical name, exact customer-requested size, quantity and optional add-ons.",

  parameters: {
    type: Type.OBJECT,

    properties: {
      itemName: {
        type: Type.STRING,
        description:
          "Exact menu item name",
      },

      size: {
        type: Type.STRING,
        description:
          "Customer-facing size. Use only a size returned by getMenu.",
      },

      quantity: {
        type: Type.NUMBER,
        description:
          "Quantity to add",
      },

      addons: {
        type: Type.ARRAY,

        items: {
          type: Type.OBJECT,

          properties: {
            name: {
              type: Type.STRING,
              description:
                "Add-on name",
            },

            quantity: {
              type: Type.NUMBER,
              description:
                "Add-on quantity",
            },
          },

          required: ["name"],
        },
      },
    },

    required: [
      "itemName",
      "size",
      "quantity",
    ],
  },
};


// ============================================================
// ADD ADDON
// ============================================================

const addAddonToCartDeclaration = {
  name: "addAddonToCart",

  description:
    "Add an add-on to an existing cart item without increasing the base item's quantity.",

  parameters: {
    type: Type.OBJECT,

    properties: {
      itemName: {
        type: Type.STRING,
        description:
          "Existing cart item name",
      },

      size: {
        type: Type.STRING,
        description:
          "Existing cart item size",
      },

      addonName: {
        type: Type.STRING,
        description:
          "Add-on name",
      },

      addonQuantity: {
        type: Type.NUMBER,
        description:
          "Add-on quantity",
      },
    },

    required: [
      "itemName",
      "size",
      "addonName",
    ],
  },
};


// ============================================================
// REMOVE ADDON
// ============================================================

const removeAddonFromCartDeclaration = {
  name: "removeAddonFromCart",

  description:
    "Remove an add-on from an existing cart item.",

  parameters: {
    type: Type.OBJECT,

    properties: {
      itemName: {
        type: Type.STRING,
        description:
          "Existing cart item name",
      },

      size: {
        type: Type.STRING,
        description:
          "Existing cart item size",
      },

      addonName: {
        type: Type.STRING,
        description:
          "Add-on name to remove",
      },
    },

    required: [
      "itemName",
      "size",
      "addonName",
    ],
  },
};


// ============================================================
// UPDATE QUANTITY
// ============================================================

const updateCartQuantityDeclaration = {
  name: "updateCartQuantity",

  description:
    "Set the exact quantity of an existing cart item. Quantity 0 removes the item.",

  parameters: {
    type: Type.OBJECT,

    properties: {
      itemName: {
        type: Type.STRING,
        description:
          "Menu item name",
      },

      size: {
        type: Type.STRING,
        description:
          "Item size",
      },

      quantity: {
        type: Type.NUMBER,
        description:
          "Final quantity",
      },
    },

    required: [
      "itemName",
      "size",
      "quantity",
    ],
  },
};


// ============================================================
// CALCULATE CART
// ============================================================

const calculateOrderDeclaration = {
  name: "calculateCurrentCart",

  description:
    "Calculate the exact backend total of the current cart including the selected sizes, add-ons, offers and discounts.",

  parameters: {
    type: Type.OBJECT,

    properties: {},
  },
};


// ============================================================
// CREATE ORDER
// ============================================================

const createOrderDeclaration = {
  name: "createCurrentOrder",

  description:
    "Create the current cart as the final order. Only use after explicit customer confirmation.",

  parameters: {
    type: Type.OBJECT,

    properties: {},
  },
};


// ============================================================
// CANCEL CURRENT ORDER
// ============================================================

const cancelCurrentOrderDeclaration = {
  name: "cancelCurrentOrder",

  description:
    "Cancel the current order only when it is unpaid/pending. Never use for a paid order. Successful cancellation ends the current session and returns a fresh session for the next customer.",

  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};


// ============================================================
// CREATE PAYMENT
// ============================================================


const createPaymentDeclaration = {
  name: "createCurrentPayment",

  description:
    "Create a payment for the current confirmed order. The customer can choose online payment or cash. Use method 'upi' internally when the customer chooses online payment.",

  parameters: {
    type: Type.OBJECT,

    properties: {
      method: {
        type: Type.STRING,

        description:
          "Internal payment method: use 'upi' for online payment or 'cash' for cash payment.",

        enum: [
          "upi",
          "cash",
        ],
      },
    },

    required: [
      "method",
    ],
  },
};


// ============================================================
// CONFIRM PAYMENT
// ============================================================

const confirmCurrentPaymentDeclaration = {
  name: "confirmCurrentPayment",

  description:
    "Privileged manager-only action. Mark the current pending payment as paid after the manager provides the configured authorization PIN. Never use this just because a customer claims payment was made.",

  parameters: {
    type: Type.OBJECT,

    properties: {
      managerPin: {
        type: Type.STRING,

        description:
          "Manager authorization PIN",
      },

      transactionId: {
        type: Type.STRING,

        description:
          "Optional UPI transaction/reference ID. Omit for cash.",
      },
    },

    required: [
      "managerPin",
    ],
  },
};





// ============================================================
// TOOL SET
// ============================================================

const tools = [
  {
    functionDeclarations: [
      getItemPriceDeclaration,
      getMenuDeclaration,
      getActiveOffersDeclaration,
      addToCartDeclaration,
      addAddonToCartDeclaration,
      removeAddonFromCartDeclaration,
      updateCartQuantityDeclaration,
      calculateOrderDeclaration,
      createOrderDeclaration,
      cancelCurrentOrderDeclaration,
      createPaymentDeclaration,
      confirmCurrentPaymentDeclaration,
    ],
  },
];


// ============================================================
// TOOL EXECUTOR
// ============================================================

const executeTool = async (
  name: string,
  args: Record<string, unknown>,
  sessionId: string
) => {

  switch (name) {

    // ========================================================
    // GET ITEM PRICE
    // ========================================================

    case "getItemPrice": {

      const itemName =
        args.itemName;

      const variant =
        args.size ??
        args.variant;

      if (
        typeof itemName !== "string" ||
        typeof variant !== "string"
      ) {
        throw new Error(
          "Invalid arguments for getItemPrice"
        );
      }

      return await getItemPriceTool(
      sessionId,
      itemName,
      variant
);
    }


    // ========================================================
    // GET MENU
    // ========================================================

    case "getMenu": {
    return await getMenuTool(
    sessionId
    );
   }


    // ========================================================
    // GET ACTIVE OFFERS
    // ========================================================

    case "getActiveOffers": {
      return await getActiveOffersTool(sessionId);
    }


    // ========================================================
    // ADD TO CART
    // ========================================================

    case "addToCart": {

      const itemName =
        args.itemName;

      const variant =
        args.size ??
        args.variant;

      const quantity =
        args.quantity;

      const addons =
        args.addons ?? [];

      if (
        typeof itemName !== "string" ||
        typeof variant !== "string" ||
        typeof quantity !== "number"
      ) {
        throw new Error(
          "Invalid arguments for addToCart"
        );
      }

      if (
        !Number.isInteger(quantity) ||
        quantity < 1
      ) {
        throw new Error(
          "Quantity must be a positive integer"
        );
      }

      if (
        !Array.isArray(addons)
      ) {
        throw new Error(
          "Invalid add-ons for addToCart"
        );
      }

      return await addToCartTool(
        sessionId,
        itemName,
        variant,
        quantity,
        addons as {
          name: string;
          quantity?: number;
        }[]
      );
    }


    // ========================================================
    // ADD ADDON
    // ========================================================

    case "addAddonToCart": {

      const itemName =
        args.itemName;

      const variant =
        args.size ??
        args.variant;

      const addonName =
        args.addonName;

      const addonQuantity =
        args.addonQuantity ?? 1;

      if (
        typeof itemName !== "string" ||
        typeof variant !== "string" ||
        typeof addonName !== "string" ||
        typeof addonQuantity !== "number"
      ) {
        throw new Error(
          "Invalid arguments for addAddonToCart"
        );
      }

      if (
        !Number.isInteger(
          addonQuantity
        ) ||
        addonQuantity < 1
      ) {
        throw new Error(
          "Addon quantity must be a positive integer"
        );
      }

      return await addAddonToCartTool(
        sessionId,
        itemName,
        variant,
        addonName,
        addonQuantity
      );
    }


    // ========================================================
    // REMOVE ADDON
    // ========================================================

    case "removeAddonFromCart": {

      const itemName =
        args.itemName;

      const variant =
        args.size ??
        args.variant;

      const addonName =
        args.addonName;

      if (
        typeof itemName !== "string" ||
        typeof variant !== "string" ||
        typeof addonName !== "string"
      ) {
        throw new Error(
          "Invalid arguments for removeAddonFromCart"
        );
      }

      return await removeAddonFromCartTool(
        sessionId,
        itemName,
        variant,
        addonName
      );
    }


    // ========================================================
    // UPDATE CART QUANTITY
    // ========================================================

    case "updateCartQuantity": {

      const itemName =
        args.itemName;

      const variant =
        args.size ??
        args.variant;

      const quantity =
        args.quantity;

      if (
        typeof itemName !== "string" ||
        typeof variant !== "string" ||
        typeof quantity !== "number"
      ) {
        throw new Error(
          "Invalid arguments for updateCartQuantity"
        );
      }

      if (
        !Number.isInteger(quantity) ||
        quantity < 0
      ) {
        throw new Error(
          "Quantity must be a non-negative integer"
        );
      }

      return await updateCartQuantityTool(
        sessionId,
        itemName,
        variant,
        quantity
      );
    }


    // ========================================================
    // CALCULATE CURRENT CART
    // ========================================================

    case "calculateCurrentCart": {

      return await calculateCurrentCartTool(
        sessionId
      );
    }


    // ========================================================
    // CREATE CURRENT ORDER
    // ========================================================

    case "createCurrentOrder": {

      return await createCurrentOrderTool(
        sessionId
      );
    }


    // ========================================================
    // CANCEL CURRENT ORDER
    // ========================================================

    case "cancelCurrentOrder": {
      return await cancelCurrentOrderTool(
        sessionId
      );
    }


    // ========================================================
    // CREATE CURRENT PAYMENT
    // ========================================================

    case "createCurrentPayment": {

      const method =
        args.method;

      if (
        method !== "upi" &&
        method !== "cash"
      ) {
        throw new Error(
          "Invalid payment method"
        );
      }

      return await createCurrentPaymentTool(
        sessionId,
        method
      );
    }


    // ========================================================
    // CONFIRM CURRENT PAYMENT
    // ========================================================

    case "confirmCurrentPayment": {

      const managerPin =
        args.managerPin;

      const transactionId =
        args.transactionId;

      if (
        typeof managerPin !== "string" ||
        !managerPin.trim()
      ) {
        throw new Error(
          "Manager authorization PIN is required"
        );
      }

      if (
        transactionId !== undefined &&
        typeof transactionId !== "string"
      ) {
        throw new Error(
          "Invalid transaction ID"
        );
      }

      return await confirmCurrentPaymentTool(
        sessionId,
        managerPin,
        transactionId
      );
    }


    // ========================================================
    // UNKNOWN TOOL
    // ========================================================

    default:
      throw new Error(
        `Unknown tool: ${name}`
      );
  }
};


// ============================================================
// GENERATE AGENT RESPONSE
// ============================================================

export const generateAgentResponse = async (
  sessionId: string,
  message: string,
  outletId: string
): Promise<AgentResponseResult> => {

  const apiKey =
    process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured"
    );
  }

  if (!sessionId) {
    throw new Error(
      "Agent session ID is required"
    );
  }

  if (!outletId || !outletId.trim()) {
    throw new Error(
      "Agent outlet ID is required"
    );
  }

  if (!message.trim()) {
    throw new Error(
      "Message cannot be empty"
    );
  }

  const ai =
    new GoogleGenAI({
      apiKey,
    });


  // ==========================================================
  // RESOLVE SESSION
  //
  // A cancelled/completed session must never be reused for a
  // new customer, even if the mobile client accidentally sends
  // one last request with the old sessionId.
  // ==========================================================

  let activeSessionId = sessionId;
  let sessionRedirected = false;

  const suppliedSession =
    await getSessionById(sessionId);

  if (
    suppliedSession.outletId.toString() !==
    outletId
  ) {
    throw new Error(
      "Session does not belong to the authenticated outlet"
    );
  }

  if (suppliedSession.status !== "active") {
    const freshSession =
      await createSession(outletId);

    activeSessionId =
      freshSession.sessionId;

    sessionRedirected = true;
  } else if (suppliedSession.orderId) {
    const linkedOrder =
      await Order.findOne({
        orderId: suppliedSession.orderId,
      }).select({
        orderStatus: 1,
        paymentStatus: 1,
      });

    if (linkedOrder?.orderStatus === "cancelled") {
      const freshSession =
        await createSession(outletId);

      activeSessionId =
        freshSession.sessionId;

      sessionRedirected = true;
    }
  }


  // ==========================================================
  // SAVE USER MESSAGE
  // ==========================================================

  await addConversationMessage(
    activeSessionId,
    "user",
    message
  );


  // ==========================================================
  // LOAD SESSION
  // ==========================================================

  const session =
    await getSession(
      activeSessionId
    );


  // ==========================================================
  // CURRENT CART CONTEXT
  // ==========================================================

  const currentCartContext = `
Current customer cart:

${
  session.items.length === 0
    ? "Cart is empty."
    : JSON.stringify(
        session.items,
        null,
        2
      )
}

Use this cart together with the conversation history
to understand references and modifications.
`;


  // ==========================================================
  // CONVERSATION HISTORY
  // ==========================================================

  const historyContents =
    session.messages
      .slice(0, -1)
      .map((msg) => ({
        role:
          msg.role === "assistant"
            ? "model"
            : "user",

        parts: [
          {
            text:
              msg.text,
          },
        ],
      }));


  // ==========================================================
  // GEMINI CONTENTS
  // ==========================================================

  const contents: any[] = [
    ...historyContents,

    {
      role: "user",

      parts: [
        {
          text: `
${currentCartContext}

Customer's latest message:
${message}
          `.trim(),
        },
      ],
    },
  ];


  // ==========================================================
  // CONFIG
  // ==========================================================

  const config = {
    systemInstruction:
      SYSTEM_INSTRUCTION,

    tools,

    maxOutputTokens: 300,

    thinkingConfig: {
      thinkingLevel:
        ThinkingLevel.MINIMAL,
    },
  };


  // ==========================================================
  // TOOL LOOP
  // ==========================================================

  const MAX_TOOL_ROUNDS = 5;

  for (
    let round = 0;
    round < MAX_TOOL_ROUNDS;
    round++
  ) {

    let response;

    try {

      response =
        await ai.models.generateContent({
          model:
            "gemini-3.5-flash-lite",

          contents,

          config,
        });

    } catch (
      error: unknown
    ) {

      console.error(
        "Gemini API error:",
        error
      );

      const errorMessage =
        error instanceof Error
          ? error.message
          : String(error);

      if (
        errorMessage.includes("429") ||
        errorMessage.includes(
          "RESOURCE_EXHAUSTED"
        ) ||
        errorMessage.includes(
          "quota"
        )
      ) {
        throw new Error(
          "AI service temporarily unavailable due to usage limits. Please try again shortly."
        );
      }

      if (
        errorMessage.includes("503") ||
        errorMessage.includes(
          "UNAVAILABLE"
        )
      ) {
        throw new Error(
          "AI service is temporarily busy. Please try again shortly."
        );
      }

      if (
        errorMessage.includes("400") ||
        errorMessage.includes(
          "INVALID_ARGUMENT"
        )
      ) {
        throw new Error(
          "AI request could not be processed."
        );
      }

      throw new Error(
        "AI service request failed. Please try again."
      );
    }


    // ========================================================
    // FUNCTION CALLS
    // ========================================================

    const functionCalls =
      response.functionCalls ??
      [];


    // ========================================================
    // FINAL TEXT
    // ========================================================

    if (
      functionCalls.length === 0
    ) {

      const finalResponse =
        response.text ??
        "Sorry sir, main samajh nahi paaya.";

      await addConversationMessage(
        activeSessionId,
        "assistant",
        finalResponse
      );

      return {
        text: finalResponse,

        newSessionId:
          sessionRedirected
            ? activeSessionId
            : null,
      };
    }


    // ========================================================
    // MODEL CONTENT WITH TOOL CALLS
    // ========================================================

    const modelContent =
      response.candidates?.[0]?.content;

    if (!modelContent) {
      throw new Error(
        "Gemini returned a function call without model content"
      );
    }

    contents.push(
      modelContent
    );


    // ========================================================
    // EXECUTE TOOLS
    // ========================================================

    const functionResponseParts:
      any[] = [];


    for (
      const functionCall of
      functionCalls
    ) {

      const functionName =
        functionCall.name;

      if (!functionName) {
        throw new Error(
          "Gemini returned a function call without a name"
        );
      }

      const functionArgs =
        functionCall.args ??
        {};





      try {

        const result =
          await executeTool(
            functionName,
            functionArgs,
            activeSessionId
          );




        // ------------------------------------------------------
        // PRIVILEGED PAYMENT COMPLETION
        //
        // After this tool succeeds:
        // - payment is paid
        // - receipt exists
        // - old session is completed
        // - new session exists
        //
        // DO NOT send another Gemini round using the old
        // session. Return the final response immediately.
        // ------------------------------------------------------

        const paymentCompletion =
          result &&
          typeof result === "object" &&
          "success" in result &&
          result.success === true &&
          (functionName === "confirmCurrentPayment" ||
            (functionName === "createCurrentPayment" &&
              "receiptReady" in result &&
              result.receiptReady === true));

        if (paymentCompletion) {

          const paymentResult =
            result as {
              success: boolean;
              newSessionId?: string | null;
              alreadyPaid?: boolean;
              receiptReady?: boolean;
              receipt?: string | null;
              method?: string;
            };


          const finalPaymentResponse =
            paymentResult.alreadyPaid
              ? "Payment pehle hi confirm ho chuka hai. Sir, bill zaroor  lijiye."
              : "Payment confirm ho gaya hai. Sir, bill zaroor  lijiye.";


          await addConversationMessage(
            activeSessionId,
            "assistant",
            finalPaymentResponse
          );


          return {
            text:
              finalPaymentResponse,

            newSessionId:
              paymentResult.newSessionId ??
              null,

            receipt:
              paymentResult.receipt ??
              null,
          };
        }


        const cancellationCompletion =
          result &&
          typeof result === "object" &&
          "success" in result &&
          result.success === true &&
          functionName === "cancelCurrentOrder";

        if (cancellationCompletion) {
          const cancellationResult =
            result as {
              success: boolean;
              orderId: string;
              newSessionId?: string | null;
            };

          const finalCancellationResponse =
            "Aapka order cancel ho gaya hai. Naya order le sakte hain.";

          await addConversationMessage(
            activeSessionId,
            "assistant",
            finalCancellationResponse
          );

          return {
            text: finalCancellationResponse,
            newSessionId:
              cancellationResult.newSessionId ??
              null,
          };
        }


        functionResponseParts.push({
          functionResponse: {

            name:
              functionName,

            ...(functionCall.id
              ? {
                  id:
                    functionCall.id,
                }
              : {}),

            response:
              result,
          },
        });

      } catch (
        error
      ) {

        console.error(
          `Tool ${functionName} failed:`,
          error
        );


        functionResponseParts.push({
          functionResponse: {

            name:
              functionName,

            ...(functionCall.id
              ? {
                  id:
                    functionCall.id,
                }
              : {}),

            response: {
              success: false,

              error:
                error instanceof Error
                  ? error.message
                  : "Tool execution failed",
            },
          },
        });
      }
    }


    // ========================================================
    // SEND TOOL RESULTS BACK TO GEMINI
    // ========================================================

    contents.push({
      role: "user",

      parts:
        functionResponseParts,
    });
  }


  throw new Error(
    "Maximum tool-calling rounds exceeded"
  );
};