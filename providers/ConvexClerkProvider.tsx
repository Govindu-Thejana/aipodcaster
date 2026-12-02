"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { ConvexReactClient, useConvexAuth, useMutation } from "convex/react";
import { ReactNode, useEffect, useRef } from "react";

import { api } from "@/convex/_generated/api";

const convex = new ConvexReactClient(
  process.env.NEXT_PUBLIC_CONVEX_URL as string
);

// Saves the signed-in user to Convex once per sign-in, so their profile exists even
// when the Clerk webhook hasn't delivered (or isn't configured on this deployment).
const SyncSignedInUser = () => {
  const { isAuthenticated } = useConvexAuth();
  const { userId } = useAuth();
  const syncCurrentUser = useMutation(api.users.syncCurrentUser);
  const syncedUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !userId || syncedUserId.current === userId) return;

    syncedUserId.current = userId;
    syncCurrentUser().catch((error) => {
      syncedUserId.current = null; // allow a retry when auth state changes
      console.error("Could not save user profile", error);
    });
  }, [isAuthenticated, userId, syncCurrentUser]);

  return null;
};

const ConvexClerkProvider = ({ children }: { children: ReactNode }) => (
  <ClerkProvider
    publishableKey={process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY as string}
    appearance={{
      layout: {
        socialButtonsVariant: "iconButton",
        logoImageUrl: "/icons/auth-logo.png",
      },
      variables: {
        colorBackground: "#15171c",
        colorPrimary: "",
        colorText: "white",
        colorInputBackground: "#1b1f29",
        colorInputText: "white",
      },
    }}
  >
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      <SyncSignedInUser />
      {children}
    </ConvexProviderWithClerk>
  </ClerkProvider>
);

export default ConvexClerkProvider;
