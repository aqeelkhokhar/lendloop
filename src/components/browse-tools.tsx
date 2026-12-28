"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { categories, conditions, keysOf, type Category } from "@/lib/labels";
import { Badge, Empty, ErrorText, Loading, useAction } from "./ui";

type Tool = FunctionReturnType<typeof api.tools.list>[number];

export function BrowseTools({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.list, category ? { category } : {});
  return (
    <>
      <label className="mb-4 flex items-center gap-2 text-sm">
        Category
        <select
          className="field w-auto"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "")}
        >
          <option value="">All</option>
          {keysOf(categories).map((key) => (
            <option key={key} value={key}>
              {categories[key]}
            </option>
          ))}
        </select>
      </label>
      {!tools ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>
          {category
            ? "No tools in this category yet."
            : "No tools yet. Add the first one under My listings."}
        </Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {tools.map((tool) => (
            <ToolCard key={tool._id} tool={tool} isAdmin={isAdmin} />
          ))}
        </ul>
      )}
    </>
  );
}

function ToolCard({ tool, isAdmin }: { tool: Tool; isAdmin: boolean }) {
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(false);
  const remove = useMutation(api.tools.remove);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { busy, error, run } = useAction();
  const ownerId = tool.owner.id;

  return (
    <li className="card flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 font-semibold break-words">{tool.name}</h2>
        <Badge tone={tool.available ? "good" : "warn"}>
          {tool.available ? "Available" : "On loan"}
        </Badge>
      </div>
      <p className="mt-1 text-sm text-muted">
        {categories[tool.category]} · {conditions[tool.condition]}
      </p>
      {tool.description && (
        <p className="mt-2 text-sm break-words">{tool.description}</p>
      )}
      <p className="mt-2 mb-3 flex items-center gap-2 text-sm text-muted">
        {tool.mine ? "Your listing" : `Lent by ${tool.owner.name}`}
        {tool.owner.trusted && <Badge tone="good">Trusted Lender</Badge>}
      </p>
      <div className="mt-auto flex flex-wrap gap-2">
        {!tool.mine && !asking && (
          <button
            className="btn-primary"
            onClick={() => {
              setAsking(true);
              setAsked(false);
            }}
          >
            Request to borrow
          </button>
        )}
        {isAdmin && ownerId && (
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(() =>
                setTrusted({ userId: ownerId, trusted: !tool.owner.trusted }),
              )
            }
          >
            {tool.owner.trusted ? "Remove trusted mark" : "Mark as trusted"}
          </button>
        )}
        {isAdmin && !tool.mine && (
          <button
            className="btn-danger"
            disabled={busy}
            onClick={() => {
              if (confirm(`Remove "${tool.name}"?`))
                void run(() => remove({ toolId: tool._id }));
            }}
          >
            Remove listing
          </button>
        )}
      </div>
      {asking && (
        <RequestForm
          toolId={tool._id}
          onDone={(sent) => {
            setAsking(false);
            setAsked(sent);
          }}
        />
      )}
      {asked && (
        <p role="status" className="mt-2 text-sm text-brand">
          Request sent. Follow it under My requests.
        </p>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  );
}

function RequestForm({
  toolId,
  onDone,
}: {
  toolId: Id<"tools">;
  onDone: (sent: boolean) => void;
}) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const request = useMutation(api.loans.request);
  const { busy, error, run } = useAction();
  return (
    <form
      className="mt-1 border-t border-line pt-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => request({ toolId, startDate, endDate })))
          onDone(true);
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm">
          From
          <input
            type="date"
            required
            className="field mt-1"
            min={today}
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              if (e.target.value > endDate) setEndDate(e.target.value);
            }}
          />
        </label>
        <label className="text-sm">
          Until
          <input
            type="date"
            required
            className="field mt-1"
            min={startDate}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </label>
      </div>
      <div className="mt-3 flex gap-2">
        <button className="btn-primary" disabled={busy}>
          Send request
        </button>
        <button type="button" className="btn" onClick={() => onDone(false)}>
          Close
        </button>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}
