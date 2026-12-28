import { PublicTools } from "@/components/public-tools";
import { SignInCta } from "@/components/sign-in-cta";

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-16">
      <p className="text-lg font-semibold text-brand">LendLoop</p>
      <h1 className="mt-6 max-w-xl text-4xl font-semibold tracking-tight">
        Borrow what you need. Lend what you don’t.
      </h1>
      <p className="mt-3 max-w-xl text-muted">
        A tool-lending board for your neighborhood.
      </p>
      <div className="mt-6">
        <SignInCta />
      </div>
      <h2 className="mt-14 mb-3 text-lg font-semibold">Available now</h2>
      <PublicTools />
    </main>
  );
}
