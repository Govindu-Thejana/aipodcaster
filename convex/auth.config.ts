// Clerk sign-in for Convex. CLERK_JWT_ISSUER_DOMAIN is the "Issuer" of the Clerk JWT
// template named "convex" (e.g. https://your-app.clerk.accounts.dev for development,
// https://clerk.your-domain.com for a production Clerk instance).
const authConfig = {
    providers: [
        {
            domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
            applicationID: "convex",
        },
    ],
};

export default authConfig;
