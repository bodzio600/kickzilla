import { payments } from "./payment-config";
export const plans = [
  {
    id: "egg",
    tier: 1,
    name: "Egg",
    icon: "🥚",
    weekly: 3,
    price: 9,
    viewers: 25,
    channels: 1,
    description: "A little monster. A solid beginning.",
  },
  {
    id: "mega",
    tier: 2,
    name: "Mega Kaiju",
    icon: "🦖",
    weekly: 8,
    price: 24,
    viewers: 100,
    channels: 1,
    description: "A bigger crowd for your next chapter.",
  },
  {
    id: "atomic",
    tier: 3,
    name: "Atomic King",
    icon: "👑",
    weekly: 24,
    price: 58,
    viewers: 500,
    channels: 1,
    description: "Room for your biggest ambitions.",
  },
];
export const availability = {
  viewers: true,
  chatbot: false,
  followbot: false,
  payments: payments.enabled,
  environment: payments.environment,
  paymentMode: payments.mode,
};
