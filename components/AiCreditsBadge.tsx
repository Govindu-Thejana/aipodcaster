"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";

import { useAiCredits } from "@/lib/useAiCredits";
import { cn } from "@/lib/utils";

interface AiCreditsBadgeProps {
  // Links to the Credits page (turn off on the Credits page itself).
  linkToCredits?: boolean;
}

// Shows how many AI credits the signed-in user has left.
const AiCreditsBadge = ({ linkToCredits = true }: AiCreditsBadgeProps) => {
  const { credits } = useAiCredits();

  if (!credits) return null;

  const resetTime = new Date(credits.resetsAt).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

  const content = (
    <>
      <Sparkles size={16} className="text-[--accent-color]" aria-hidden="true" />
      {credits.unlimited ? (
        <span className="text-14 font-semibold text-white-1">Unlimited AI credits</span>
      ) : (
        <span className="text-14 font-semibold text-white-1">
          {credits.totalRemaining} AI credits left
          <span className="text-12 font-normal text-white-3">
            {" "}
            · {credits.dailyRemaining}/{credits.dailyLimit} free today
            {credits.purchased > 0 && ` · ${credits.purchased} purchased`}
          </span>
        </span>
      )}
    </>
  );

  const className = "flex items-center gap-2 rounded-full bg-black-1 px-4 py-2";
  const title = `Free credits reset daily at ${resetTime}`;

  return linkToCredits ? (
    <Link
      href="/credits"
      className={cn(className, "transition-colors hover:bg-black-2")}
      title={`${title}. Click to get more credits.`}
    >
      {content}
    </Link>
  ) : (
    <div className={className} title={title}>
      {content}
    </div>
  );
};

export default AiCreditsBadge;
