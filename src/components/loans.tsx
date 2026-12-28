"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import {
  eventKinds,
  eventStatuses,
  formatDay,
  loanStatuses,
  timeAgo,
} from "@/lib/labels";
import { Badge, Empty, ErrorText, Loading, useAction } from "./ui";

type Loan = FunctionReturnType<typeof api.loans.myRequests>[number];

export function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useMutation(api.loans.cancel);
  return (
    <LoanList
      loans={loans}
      empty="You have not asked to borrow anything yet."
      people={(loan) => `From ${loan.ownerName}`}
      actions={(loan) =>
        loan.status === "pending"
          ? [
              {
                label: "Cancel request",
                go: () => cancel({ loanId: loan._id }),
              },
            ]
          : []
      }
    />
  );
}

export function IncomingRequests() {
  const loans = useQuery(api.loans.incoming);
  const respond = useMutation(api.loans.respond);
  const markReturned = useMutation(api.loans.markReturned);
  return (
    <LoanList
      loans={loans}
      empty="Nobody has asked for your tools yet."
      people={(loan) => `For ${loan.borrowerName}`}
      actions={(loan) => {
        const loanId = loan._id;
        if (loan.status === "pending")
          return [
            {
              label: "Approve",
              primary: true,
              go: () => respond({ loanId, approve: true }),
            },
            { label: "Decline", go: () => respond({ loanId, approve: false }) },
          ];
        if (loan.status === "approved")
          return [
            {
              label: "Mark as returned",
              primary: true,
              go: () => markReturned({ loanId }),
            },
          ];
        return [];
      }}
    />
  );
}

export function AllLoans() {
  return (
    <LoanList
      loans={useQuery(api.loans.all)}
      empty="There are no loans yet."
      people={(loan) => `${loan.ownerName} to ${loan.borrowerName}`}
      actions={() => []}
    />
  );
}

type Action = { label: string; primary?: boolean; go: () => Promise<unknown> };

function LoanList({
  loans,
  empty,
  people,
  actions,
}: {
  loans: Loan[] | undefined;
  empty: string;
  people: (loan: Loan) => string;
  actions: (loan: Loan) => Action[];
}) {
  const now = useNow();
  if (!loans) return <Loading />;
  if (loans.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="grid gap-3">
      {loans.map((loan) => (
        <LoanRow
          key={loan._id}
          loan={loan}
          now={now}
          people={people(loan)}
          actions={actions(loan)}
        />
      ))}
    </ul>
  );
}

function LoanRow({
  loan,
  now,
  people,
  actions,
}: {
  loan: Loan;
  now: number;
  people: string;
  actions: Action[];
}) {
  const { busy, error, run } = useAction();
  return (
    <li className="card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold break-words">{loan.toolName}</h2>
          <p className="mt-1 text-sm text-muted">
            {people} · {formatDay(loan.startDate)} to {formatDay(loan.endDate)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={tone(loan)}>
            {loan.overdue ? "Overdue" : loanStatuses[loan.status]}
          </Badge>
          {actions.map((action) => (
            <button
              key={action.label}
              className={action.primary ? "btn-primary" : "btn"}
              disabled={busy}
              onClick={() => run(action.go)}
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
      {loan.activity.length > 0 && (
        <ul
          aria-label="Automation activity"
          className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-2 text-xs text-muted"
        >
          {loan.activity.map((event) => (
            <li
              key={`${event.kind}-${event.at}`}
              className={event.status === "failed" ? "text-red-700" : undefined}
            >
              {eventKinds[event.kind]} {eventStatuses[event.status]}{" "}
              {timeAgo(event.at, now)}
            </li>
          ))}
        </ul>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  );
}

function tone(loan: Loan) {
  if (loan.overdue) return "bad";
  if (loan.status === "approved") return "good";
  if (loan.status === "pending") return "warn";
  return "neutral";
}

/** The current time, refreshed every minute for the "ago" labels. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
