// Credit plans sold through Stripe, shared by the server and the client.
// Keep this file free of server-only imports so the client can import it.
//
// To change prices, edit `amount` (in the currency's smallest unit, e.g. cents).
// The currency is set with the Convex env var STRIPE_CURRENCY (default "usd");
// if you change it, review the amounts too.

export const DEFAULT_CURRENCY = "usd";

export interface CreditPlan {
  id: string;
  name: string;
  description: string;
  credits: number; // credits granted per purchase / per billing period
  amount: number; // price in the currency's smallest unit (e.g. cents)
  interval?: "month"; // set for subscriptions; one-time purchase otherwise
  featured?: boolean;
}

export const CREDIT_PLANS: readonly CreditPlan[] = [
  {
    id: "starter",
    name: "Starter",
    description: "A one-time pack to try more AI features.",
    credits: 50,
    amount: 300,
  },
  {
    id: "creator",
    name: "Creator",
    description: "A one-time pack for regular podcasting.",
    credits: 150,
    amount: 700,
    featured: true,
  },
  {
    id: "pro",
    name: "Pro",
    description: "Fresh credits every month. Cancel anytime.",
    credits: 300,
    amount: 500,
    interval: "month",
  },
];

export const getCreditPlan = (planId: string) => CREDIT_PLANS.find((plan) => plan.id === planId);

// Formats an amount in minor units, e.g. formatPrice(300, "usd") -> "$3.00".
export const formatPrice = (amount: number, currency: string) => {
  const formatter = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: currency.toUpperCase(),
  });
  const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(amount / 10 ** fractionDigits);
};
