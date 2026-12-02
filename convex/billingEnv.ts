import { DEFAULT_CURRENCY } from "./billingConfig";

// Server-side billing settings (no Convex functions here, so both the default
// runtime (billing.ts) and the Node.js runtime (stripe.ts) can import it).

// ISO currency code for Stripe prices, from STRIPE_CURRENCY (default "usd").
export const getCurrency = () =>
  process.env.STRIPE_CURRENCY?.trim().toLowerCase() || DEFAULT_CURRENCY;
