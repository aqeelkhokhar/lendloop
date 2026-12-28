"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { categories } from "@/lib/labels";
import { Empty, Loading } from "./ui";

export function PublicTools() {
  const tools = useQuery(api.tools.listPublic);
  if (!tools) return <Loading />;
  if (tools.length === 0)
    return <Empty>No tools are available right now.</Empty>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-white">
      {tools.map((tool, index) => (
        <li key={index} className="flex justify-between gap-4 px-4 py-3">
          <span className="min-w-0 truncate font-medium">{tool.name}</span>
          <span className="shrink-0 text-sm text-muted">
            {categories[tool.category]}
          </span>
        </li>
      ))}
    </ul>
  );
}
