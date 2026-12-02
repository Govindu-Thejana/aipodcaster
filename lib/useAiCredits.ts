import { useQuery } from "convex/react";

import { api } from "@/convex/_generated/api";
import { AI_CREDIT_COSTS } from "@/convex/aiConfig";
import type { AiFeature } from "@/convex/aiConfig";

// Live AI credit status for the signed-in user (updates automatically after each use).
// `canAfford` is for UI feedback only; the server enforces the real limits.
export const useAiCredits = () => {
  const credits = useQuery(api.aiCredits.getMyCredits);

  const canAfford = (feature: AiFeature) =>
    !credits || credits.unlimited || credits.totalRemaining >= AI_CREDIT_COSTS[feature];

  return { credits, canAfford };
};
