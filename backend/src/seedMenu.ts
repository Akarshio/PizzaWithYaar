import dotenv from "dotenv";
import mongoose from "mongoose";
import { MenuItem } from "./modules/menu/menu.model.js";
import { connectDB } from "./db/connection.js";

dotenv.config();

const menu = [
  // =========================
  // VEG PIZZAS
  // =========================

  {
    name: "Farmhouse",
    category: "Veg Pizza",
    description: "Mushroom, Onion, Capsicum, Red Paprika",

    variants: [
      { name: "regular", price: 180 },
      { name: "medium", price: 290 },
      { name: "big", price: 389 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Indi Tandoori Paneer",
    category: "Veg Pizza",
    description:
      "Tandoori Paneer, Capsicum, Red Paprika, Tandoori Mayo",

    variants: [
      { name: "regular", price: 190 },
      { name: "medium", price: 330 },
      { name: "big", price: 430 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Veg Extravaganza",
    category: "Veg Pizza",
    description:
      "Black Olive, Capsicum, Jalapeno, Onion, Mushroom, Corn & Extra Cheese",

    variants: [
      { name: "regular", price: 280 },
      { name: "medium", price: 399 },
      { name: "big", price: 549 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Peppy Paneer",
    category: "Veg Pizza",
    description: "Paneer, Red Paprika, Capsicum",

    variants: [
      { name: "regular", price: 169 },
      { name: "medium", price: 290 },
      { name: "big", price: 399 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Makhni Paneer Capsicum",
    category: "Veg Pizza",
    description: "Makhni Sauce, Paneer & Capsicum",

    variants: [
      { name: "regular", price: 149 },
      { name: "medium", price: 279 },
      { name: "big", price: 399 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Sweet Chilli Veggie",
    category: "Veg Pizza",
    description: "Corn, Capsicum, Onion & Red Paprika",

    variants: [
      { name: "regular", price: 169 },
      { name: "medium", price: 299 },
      { name: "big", price: 399 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Mushroom & Tandoori Paneer",
    category: "Veg Pizza",
    description: "Mushroom, Paneer, Capsicum & Tandoori",

    variants: [
      { name: "regular", price: 209 },
      { name: "medium", price: 369 },
      { name: "big", price: 479 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Cheese Corn & Onion",
    category: "Veg Pizza",
    description: "Cheese n Corn n Onion",

    variants: [
      { name: "regular", price: 139 },
      { name: "medium", price: 259 },
      { name: "big", price: 399 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Cheese Corn",
    category: "Veg Pizza",
    description: "Cheese n Corn",

    variants: [
      { name: "regular", price: 129 },
      { name: "medium", price: 259 },
      { name: "big", price: 399 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Paneer Capsicum",
    category: "Veg Pizza",
    description: "Paneer, Capsicum",

    variants: [
      { name: "regular", price: 129 },
      { name: "medium", price: 229 },
      { name: "big", price: 399 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Fresh Veggie",
    category: "Veg Pizza",
    description: "Onion, Capsicum",

    variants: [
      { name: "regular", price: 119 },
      { name: "medium", price: 229 },
      { name: "big", price: 399 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Paneer Onion Capsicum",
    category: "Veg Pizza",
    description: "Paneer, Onion, Capsicum",

    variants: [
      { name: "regular", price: 129 },
      { name: "medium", price: 249 },
      { name: "big", price: 399 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Cheese N Onion",
    category: "Veg Pizza",
    description: "Cheese n Onion",

    variants: [
      { name: "regular", price: 100 },
      { name: "medium", price: 249 },
      { name: "big", price: 399 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Creamon Pizza",
    category: "Veg Pizza",
    description: "Liquid Cheese & Onion",

    variants: [{ name: "small", price: 49 }],

    addOns: [],
    active: true,
  },

  // =========================
  // VOLCANO PIZZA
  // =========================

  {
    name: "Peppy Paneer",
    category: "Volcano Pizza",
    description: "Paneer, Red Paprika, Capsicum",

    variants: [
      { name: "regular", price: 280 },
      { name: "medium", price: 430 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Mushroom & Tandoori Paneer",
    category: "Volcano Pizza",
    description: "Mushroom, Paneer, Capsicum & Tandoori",

    variants: [
      { name: "regular", price: 350 },
      { name: "medium", price: 539 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Cheese N Corn",
    category: "Volcano Pizza",
    description: "Cheese n Corn",

    variants: [
      { name: "regular", price: 280 },
      { name: "medium", price: 430 },
    ],

    addOns: [],
    active: true,
  },

  // =========================
  // HEART SHAPE PIZZA
  // =========================

  {
    name: "Cheese Corn",
    category: "Heart Shape Pizza",
    description: "Cheese n Corn",

    variants: [
      { name: "medium", price: 299 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Mushroom & Paneer",
    category: "Heart Shape Pizza",
    description: "Mushroom, Paneer, Capsicum & Tandoori",

    variants: [
      { name: "medium", price: 389 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Indi Tandoori Paneer",
    category: "Heart Shape Pizza",
    description: "Mushroom, Paneer, Capsicum & Tandoori",

    variants: [
      { name: "medium", price: 345 },
    ],

    addOns: [],
    active: true,
  },

  // =========================
  // MOMO
  // =========================

  {
    name: "Veg Masala Momo",
    category: "Momo",

    variants: [
      { name: "half", price: 40 },
      { name: "full", price: 80 },
    ],

    addOns: [],
    active: true,
  },

  {
    name: "Paneer Masala Momo",
    category: "Momo",

    variants: [
      { name: "half", price: 70 },
      { name: "full", price: 140 },
    ],

    addOns: [],
    active: true,
  },

  // =========================
  // DESSERT
  // =========================

  {
    name: "Choco Lava Cake",
    category: "Dessert",
    description: "Rich, Molten & Indulgent",

    variants: [
      { name: "regular", price: 89 },
    ],

    addOns: [],
    active: true,
  },

  // =========================
  // COLD DRINKS
  // =========================

  {
    name: "Diet Coke",
    category: "Cold Drinks",

    variants: [],
    addOns: [],
    active: true,
  },

  {
    name: "Thums Up",
    category: "Cold Drinks",

    variants: [],
    addOns: [],
    active: true,
  },

  {
    name: "Maaza",
    category: "Cold Drinks",

    variants: [],
    addOns: [],
    active: true,
  },

  {
    name: "Limca",
    category: "Cold Drinks",

    variants: [],
    addOns: [],
    active: true,
  },

  {
    name: "Sprite",
    category: "Cold Drinks",

    variants: [],
    addOns: [],
    active: true,
  },
];

const seedMenu = async (): Promise<void> => {
  try {
    await connectDB();

    await MenuItem.deleteMany({});

    await MenuItem.insertMany(menu);

    console.log(`✅ ${menu.length} menu items inserted successfully`);

    await mongoose.connection.close();
    process.exit(0);
  } catch (error) {
    console.error("❌ Menu seed failed:", error);

    await mongoose.connection.close();
    process.exit(1);
  }
};

seedMenu();