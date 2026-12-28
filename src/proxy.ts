import { clerkMiddleware } from "@clerk/nextjs/server";

// Makes the session available. Access is checked in the page and, for all data,
// inside every Convex function.
export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico)).*)",
    "/(api|trpc)(.*)",
  ],
};
