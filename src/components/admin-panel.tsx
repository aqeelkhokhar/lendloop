"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { eventKinds } from "@/lib/labels";
import { AllLoans } from "./loans";
import { Empty, ErrorText, Loading, useAction } from "./ui";

export function AdminPanel() {
  const failed = useQuery(api.notifications.failed);
  const retry = useMutation(api.notifications.retry);
  const { busy, error, run } = useAction();
  return (
    <>
      <p className="mb-6 text-sm text-muted">
        Remove listings and mark trusted lenders under All tools.
      </p>
      <h2 className="mb-3 font-semibold">Failed automation</h2>
      {!failed ? (
        <Loading />
      ) : failed.length === 0 ? (
        <Empty>Nothing has failed.</Empty>
      ) : (
        <ul className="grid gap-2">
          {failed.map((event) => (
            <li
              key={event._id}
              className="card flex items-center justify-between gap-3 text-sm"
            >
              <span>
                {eventKinds[event.kind]}: {event.error} (attempts:{" "}
                {event.attempts})
              </span>
              {event.canRetry && (
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => run(() => retry({ eventId: event._id }))}
                >
                  Send again
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ErrorText>{error}</ErrorText>
      <h2 className="mt-8 mb-3 font-semibold">All loans</h2>
      <AllLoans />
    </>
  );
}
