"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import {
  categories,
  conditions,
  keysOf,
  type Category,
  type Condition,
} from "@/lib/labels";
import { Badge, Empty, ErrorText, Loading, useAction } from "./ui";

type Listing = FunctionReturnType<typeof api.tools.mine>[number];

export function MyListings() {
  const tools = useQuery(api.tools.mine);
  const [adding, setAdding] = useState(false);
  const create = useMutation(api.tools.create);
  return (
    <>
      {adding ? (
        <div className="card mb-4">
          <h2 className="mb-3 font-semibold">List a tool</h2>
          <ToolForm
            submitLabel="Add listing"
            onSubmit={create}
            onClose={() => setAdding(false)}
          />
        </div>
      ) : (
        <button className="btn-primary mb-4" onClick={() => setAdding(true)}>
          List a tool
        </button>
      )}
      {!tools ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>You have not listed any tools yet.</Empty>
      ) : (
        <ul className="grid gap-3">
          {tools.map((tool) => (
            <ListingRow key={tool._id} tool={tool} />
          ))}
        </ul>
      )}
    </>
  );
}

function ListingRow({ tool }: { tool: Listing }) {
  const [editing, setEditing] = useState(false);
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const { busy, error, run } = useAction();
  if (editing)
    return (
      <li className="card">
        <ToolForm
          initial={tool}
          submitLabel="Save"
          onSubmit={(fields) => update({ toolId: tool._id, ...fields })}
          onClose={() => setEditing(false)}
        />
      </li>
    );
  return (
    <li className="card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold break-words">{tool.name}</h2>
          <p className="mt-1 text-sm text-muted">
            {categories[tool.category]} · {conditions[tool.condition]}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={tool.available ? "good" : "warn"}>
            {tool.available ? "Available" : "On loan"}
          </Badge>
          <button className="btn" onClick={() => setEditing(true)}>
            Edit
          </button>
          <button
            className="btn-danger"
            disabled={busy}
            onClick={() => {
              if (confirm(`Delete "${tool.name}"?`))
                void run(() => remove({ toolId: tool._id }));
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {tool.description && (
        <p className="mt-2 text-sm break-words">{tool.description}</p>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  );
}

type Fields = {
  name: string;
  category: Category;
  condition: Condition;
  description: string;
};

function ToolForm({
  initial,
  submitLabel,
  onSubmit,
  onClose,
}: {
  initial?: Fields;
  submitLabel: string;
  onSubmit: (fields: Fields) => Promise<unknown>;
  onClose: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const fields: Fields = {
          name: String(form.get("name")),
          category: form.get("category") as Category,
          condition: form.get("condition") as Condition,
          description: String(form.get("description")),
        };
        if (await run(() => onSubmit(fields))) onClose();
      }}
    >
      <label className="text-sm sm:col-span-2">
        Name
        <input
          name="name"
          required
          minLength={2}
          maxLength={80}
          defaultValue={initial?.name}
          className="field mt-1"
        />
      </label>
      <label className="text-sm">
        Category
        <select
          name="category"
          defaultValue={initial?.category}
          className="field mt-1"
        >
          {keysOf(categories).map((key) => (
            <option key={key} value={key}>
              {categories[key]}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        Condition
        <select
          name="condition"
          defaultValue={initial?.condition ?? "good"}
          className="field mt-1"
        >
          {keysOf(conditions).map((key) => (
            <option key={key} value={key}>
              {conditions[key]}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm sm:col-span-2">
        Short description
        <textarea
          name="description"
          rows={2}
          maxLength={500}
          defaultValue={initial?.description}
          className="field mt-1"
        />
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn-primary" disabled={busy}>
          {submitLabel}
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="sm:col-span-2">
        <ErrorText>{error}</ErrorText>
      </div>
    </form>
  );
}
