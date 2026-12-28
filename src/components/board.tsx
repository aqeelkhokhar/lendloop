"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { AdminPanel } from "./admin-panel";
import { BrowseTools } from "./browse-tools";
import { IncomingRequests, MyRequests } from "./loans";
import { MyListings } from "./my-listings";
import { ErrorText, Loading } from "./ui";

const tabs = {
  browse: "All tools",
  listings: "My listings",
  requests: "My requests",
  incoming: "Incoming requests",
  admin: "Admin",
};
type Tab = keyof typeof tabs;

export function Board() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const sync = useMutation(api.users.sync);
  const [syncFailed, setSyncFailed] = useState(false);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [tab, setTab] = useState<Tab>("browse");

  useEffect(() => {
    if (isAuthenticated) sync().catch(() => setSyncFailed(true));
  }, [isAuthenticated, sync]);

  const visible = (Object.keys(tabs) as Tab[]).filter(
    (key) => key !== "admin" || me?.role === "admin",
  );

  return (
    <div className="mx-auto max-w-4xl px-5 py-6">
      <header className="flex items-center justify-between">
        <Link href="/" className="text-lg font-semibold text-brand">
          LendLoop
        </Link>
        <UserButton />
      </header>

      {me ? (
        <>
          <nav
            aria-label="Board"
            className="mt-6 mb-6 flex gap-1 overflow-x-auto border-b border-line"
          >
            {visible.map((key) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                aria-current={tab === key ? "page" : undefined}
                className={`-mb-px shrink-0 cursor-pointer border-b-2 px-3 py-2 text-sm font-medium ${
                  tab === key
                    ? "border-brand text-brand"
                    : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {tabs[key]}
              </button>
            ))}
          </nav>
          <main>
            <h1 className="sr-only">{tabs[tab]}</h1>
            {tab === "browse" && <BrowseTools isAdmin={me.role === "admin"} />}
            {tab === "listings" && <MyListings />}
            {tab === "requests" && <MyRequests />}
            {tab === "incoming" && <IncomingRequests />}
            {tab === "admin" && me.role === "admin" && <AdminPanel />}
          </main>
        </>
      ) : syncFailed || (!isLoading && !isAuthenticated) ? (
        <ErrorText>
          Your session could not be connected. Please reload, or sign in again.
        </ErrorText>
      ) : (
        <Loading />
      )}
    </div>
  );
}
