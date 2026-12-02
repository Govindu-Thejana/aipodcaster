"use client";

import { useAction, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { Loader } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import AiCreditsBadge from "@/components/AiCreditsBadge";
import LoaderSpinner from "@/components/LoaderSpinner";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { api } from "@/convex/_generated/api";
import { AI_CREDIT_COSTS } from "@/convex/aiConfig";
import { formatPrice, getCreditPlan } from "@/convex/billingConfig";
import type { CreditPlan } from "@/convex/billingConfig";
import { useAiCredits } from "@/lib/useAiCredits";
import { cn } from "@/lib/utils";

const formatDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

const Credits = ({
  searchParams: { checkout },
}: {
  searchParams: { checkout?: string };
}) => {
  const router = useRouter();
  const { toast } = useToast();
  const { credits } = useAiCredits();
  const pricing = useQuery(api.billing.getPlans);
  const billing = useQuery(api.billing.getMyBilling);
  const createCheckoutSession = useAction(api.stripe.createCheckoutSession);
  const createPortalSession = useAction(api.stripe.createPortalSession);
  const [pendingPlanId, setPendingPlanId] = useState<string | null>(null);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const handledCheckout = useRef(false);

  // Feedback after returning from Stripe Checkout (shown once), then clean the URL.
  useEffect(() => {
    if (!checkout || handledCheckout.current) return;
    handledCheckout.current = true;

    if (checkout === "success") {
      toast({ title: "Payment successful! Your credits will appear in a moment." });
    } else if (checkout === "cancelled") {
      toast({ title: "Checkout cancelled. You have not been charged." });
    }
    router.replace("/credits");
  }, [checkout, router, toast]);

  const showError = (error: unknown, fallback: string) => {
    console.error(fallback, error);
    toast({
      title: error instanceof ConvexError ? String(error.data) : fallback,
      variant: "destructive",
    });
  };

  const handleBuy = async (plan: CreditPlan) => {
    setPendingPlanId(plan.id);
    try {
      const { url } = await createCheckoutSession({ planId: plan.id });
      window.location.assign(url); // Stripe-hosted checkout page
    } catch (error) {
      showError(error, "Could not start checkout");
      setPendingPlanId(null);
    }
  };

  const handleManageBilling = async () => {
    setIsOpeningPortal(true);
    try {
      const { url } = await createPortalSession({});
      window.location.assign(url); // Stripe-hosted customer portal
    } catch (error) {
      showError(error, "Could not open billing");
      setIsOpeningPortal(false);
    }
  };

  if (!pricing || billing === undefined) return <LoaderSpinner />;

  const { plans, currency } = pricing;
  const subscription = billing?.subscription ?? null;
  const subscribedPlan = subscription ? getCreditPlan(subscription.planId) : undefined;

  return (
    <section className="mt-9 flex flex-col gap-9">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-20 font-bold text-white-1">AI Credits</h1>
          <AiCreditsBadge linkToCredits={false} />
        </div>
        <p className="text-16 font-medium text-white-2">
          Every account gets {credits?.dailyLimit ?? "free"} free AI credits per day. Purchased
          credits never expire and are used after your free daily credits.
        </p>
        <p className="text-14 text-white-3">
          AI script: {AI_CREDIT_COSTS.script} credit · Audio: {AI_CREDIT_COSTS.audio} credits ·
          Thumbnail: {AI_CREDIT_COSTS.thumbnail} credits
        </p>
      </header>

      {subscription && (
        <div className="flex flex-col gap-4 rounded-xl border border-black-6 bg-black-1 p-6 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-1">
            <h2 className="text-18 font-bold text-white-1">
              {subscribedPlan?.name ?? "Subscription"} plan
            </h2>
            <p className="text-14 text-white-2">
              {subscription.status === "past_due" || subscription.status === "unpaid"
                ? "Your last payment failed. Please update your payment method."
                : subscription.currentPeriodEnd
                  ? `${subscription.cancelAtPeriodEnd ? "Ends" : "Renews"} on ${formatDate(subscription.currentPeriodEnd)}`
                  : "Your subscription is being set up."}
            </p>
          </div>
          <Button
            type="button"
            className="text-16 bg-[--accent-color] font-bold text-white-1"
            onClick={handleManageBilling}
            disabled={isOpeningPortal}
          >
            {isOpeningPortal ? (
              <>
                Opening
                <Loader size={20} className="animate-spin ml-2" />
              </>
            ) : (
              "Manage subscription"
            )}
          </Button>
        </div>
      )}

      <section className="flex flex-col gap-5">
        <h2 className="text-18 font-bold text-white-1">Get more credits</h2>
        <div className="grid gap-6 md:grid-cols-3">
          {plans.map((plan) => {
            const isCurrentPlan = subscription?.planId === plan.id;
            const blockedBySubscription = Boolean(plan.interval && subscription);

            return (
              <div
                key={plan.id}
                className={cn(
                  "relative flex flex-col gap-4 rounded-xl border border-black-6 bg-black-1 p-6",
                  { "border-[--accent-color]": plan.featured }
                )}
              >
                {plan.featured && (
                  <span className="text-12 absolute -top-3 left-6 rounded-full bg-[--accent-color] px-3 py-1 font-bold text-white-1">
                    Best value
                  </span>
                )}
                <div className="flex flex-col gap-1">
                  <h3 className="text-18 font-bold text-white-1">{plan.name}</h3>
                  <p className="text-14 text-white-3">{plan.description}</p>
                </div>
                <p className="text-white-1">
                  <span className="text-32 font-extrabold">
                    {formatPrice(plan.amount, currency)}
                  </span>
                  {plan.interval && <span className="text-14 text-white-3"> / month</span>}
                </p>
                <p className="text-16 font-semibold text-white-1">
                  {plan.credits} AI credits{plan.interval ? " every month" : ""}
                </p>
                <Button
                  type="button"
                  className="text-16 mt-auto w-full bg-[--accent-color] font-bold text-white-1"
                  onClick={() => handleBuy(plan)}
                  disabled={pendingPlanId !== null || blockedBySubscription}
                >
                  {pendingPlanId === plan.id ? (
                    <>
                      Redirecting
                      <Loader size={20} className="animate-spin ml-2" />
                    </>
                  ) : isCurrentPlan ? (
                    "Current plan"
                  ) : plan.interval ? (
                    "Subscribe"
                  ) : (
                    "Buy now"
                  )}
                </Button>
              </div>
            );
          })}
        </div>
        <p className="text-12 text-gray-1">
          Payments are processed securely by Stripe. Card details never reach our servers.
        </p>
      </section>

      <section className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-18 font-bold text-white-1">Purchase history</h2>
          {billing?.hasBillingAccount && !subscription && (
            <button
              type="button"
              className="text-16 font-semibold text-[--accent-color] disabled:opacity-50"
              onClick={handleManageBilling}
              disabled={isOpeningPortal}
            >
              {isOpeningPortal ? "Opening…" : "Billing & invoices"}
            </button>
          )}
        </div>
        {billing && billing.purchases.length > 0 ? (
          <ul className="flex flex-col">
            {billing.purchases.map((purchase) => (
              <li
                key={purchase.id}
                className="flex items-center justify-between gap-4 border-b border-black-5 py-4"
              >
                <div className="flex flex-col">
                  <span className="text-16 font-semibold text-white-1">
                    {getCreditPlan(purchase.planId)?.name ?? purchase.planId} · +{purchase.credits}{" "}
                    credits
                  </span>
                  <span className="text-14 text-white-3">{formatDate(purchase.createdAt)}</span>
                </div>
                <span className="text-16 font-semibold text-white-2">
                  {formatPrice(purchase.amount, purchase.currency)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-16 text-white-3">No purchases yet.</p>
        )}
      </section>
    </section>
  );
};

export default Credits;
