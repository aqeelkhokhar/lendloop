import { auth } from "@clerk/nextjs/server";
import { Board } from "@/components/board";

export default async function BoardPage() {
  await auth.protect();
  return <Board />;
}
