"use client";

import Link from "next/link";
import { SignInButton, useAuth } from "@clerk/nextjs";

export function SignInCta() {
  const { isLoaded, isSignedIn } = useAuth();
  if (isLoaded && isSignedIn)
    return (
      <Link href="/app" className="btn-primary">
        Open the board
      </Link>
    );
  return (
    <SignInButton mode="modal" forceRedirectUrl="/app">
      <button className="btn-primary" disabled={!isLoaded}>
        Sign in to lend or borrow
      </button>
    </SignInButton>
  );
}
