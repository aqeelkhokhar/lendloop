# LendLoop

A tool-lending board for a neighborhood. Neighbors list tools, ask to borrow them, and get notifications and overdue reminders through n8n.

**Stack:** Next.js (App Router), Clerk, Convex, n8n, TypeScript.

## Run it locally

You need Node 22 or newer, Docker, and a free [Clerk](https://clerk.com) app. Convex can run on your computer without an account.

1. **Install:** `npm install`, then `cp .env.example .env.local`
2. **Clerk:** in the dashboard, copy the two API keys into `.env.local`. Under User & authentication > User model, require first and last name, because neighbors see each other's first name. Then add a JWT template named exactly `convex` with these claims:

   ```json
   {
     "aud": "convex",
     "name": "{{user.full_name}}",
     "given_name": "{{user.first_name}}",
     "email": "{{user.primary_email_address}}"
   }
   ```

3. **Convex:** run `npx convex dev`. On the first run it stops and asks for the Clerk issuer, which is the "Issuer" shown on the JWT template:

   ```sh
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
   npx convex dev # keep this running
   ```

4. **n8n:** with Convex running, open a second terminal and run `npm run n8n:setup`. It starts n8n and a local mailbox, creates the secrets, stores them as n8n credentials, imports and publishes the workflows, and gives Convex the matching secrets.
5. **App:** `npm run dev`, then open http://localhost:3000

| Address               | What it is                                                |
| --------------------- | --------------------------------------------------------- |
| http://localhost:3000 | LendLoop                                                  |
| http://localhost:5678 | n8n. The first visit asks you to create a local owner     |
| http://localhost:8025 | Mailpit, which shows every email instead of delivering it |

**Make someone an admin** after they have signed in once:

```sh
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

**Try a reminder without waiting for a day to pass:** add an approved loan with a past `endDate` in the Convex dashboard (`npx convex dashboard`), then open "LendLoop: overdue reminders" in n8n and run it from "Run now".

The setup above uses Convex on your computer. n8n reaches it at `http://host.docker.internal:3211`. For a Convex cloud deployment, change `convexUrl` in the workflow's Config step to your `https://….convex.site` address. Convex must also be able to reach n8n, so n8n then needs a public URL.

### Checks

```sh
npm test          # access rules, loan rules, signing, retries, idempotency
npm run typecheck
npm run lint
```

## Environment variables

| Name                                | Where                  | Purpose                         |
| ----------------------------------- | ---------------------- | ------------------------------- |
| `NEXT_PUBLIC_CONVEX_URL`            | `.env.local`           | Convex address for the browser  |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local`           | Clerk, public                   |
| `CLERK_SECRET_KEY`                  | `.env.local`           | Clerk, server only              |
| `CLERK_JWT_ISSUER_DOMAIN`           | Convex                 | Whose tokens Convex accepts     |
| `N8N_WEBHOOK_URL`                   | Convex                 | Where notifications are sent    |
| `N8N_WEBHOOK_SECRET`                | Convex, n8n credential | Signs Convex to n8n             |
| `N8N_CALLBACK_SECRET`               | Convex, n8n credential | Signs n8n to Convex             |
| `N8N_ENCRYPTION_KEY`                | `n8n/.env`             | Encrypts credentials inside n8n |

`n8n/.env` is created by the setup script and ignored by Git.

## Architecture

```
Browser ── Clerk session token ──> Convex (data, rules, scheduler)
                                     │  ▲
          signed webhook, retried    │  │  signed fetch, claim and report
                                     ▼  │
                                    n8n ──> email
```

- **`convex/`** holds all rules. `tools.ts` and `loans.ts` are the public functions, `notifications.ts` sends events to n8n, and `reminders.ts` with `http.ts` is what n8n can call.
- **`src/`** is a thin interface over those functions.
- **`n8n/workflows/`** has three workflows: request notification, overdue reminders and error alerts.

### Request notification

A status change, its `automationEvents` row and the scheduled delivery are saved in one Convex transaction, so a notification exists if and only if the change happened. Convex tries up to five times, with growing pauses. After that the event shows as failed on the loan and on the admin page, where it can be sent again.

### Overdue reminders

Every day at 09:00 UTC, n8n:

1. fetches the overdue loans that have not had a reminder today,
2. **claims** each reminder in Convex before sending anything,
3. sends the email,
4. **reports** the result back to Convex.

A reminder is identified by loan and day. Claiming or reporting twice from the same run gives the same answer, and another run cannot take a claim for 30 minutes. "Sent" is final. If a tool comes back between steps 1 and 2, the claim is refused and nobody is chased.

### When something fails

| Failure                         | What happens                                                                      |
| ------------------------------- | --------------------------------------------------------------------------------- |
| n8n is down or returns an error | Convex retries, then marks the event as failed for admins                         |
| Wrong signature                 | Refused with 401, not retried, marked as failed                                   |
| Answer to a webhook is lost     | Convex retries. n8n remembers sent events for 7 days and does not email twice     |
| One reminder email fails        | The others still go out. The failed one is reported, and the run ends as an error |
| Any workflow run fails          | The error workflow emails the operator with the step and message                  |

## Security decisions

- **Rules live in Convex.** Every function finds the user from the verified token. The browser never sends a user id or role for itself. Hiding a button is only for convenience.
- **Roles cannot be changed from the app.** `setRole` is an internal function, so it needs deployment access.
- **Admins are limited too.** They can remove a listing but not rewrite it or answer for its owner.
- **Signed in both directions.** HMAC-SHA256 covers the timestamp, method, path and exact body. Requests older than five minutes are refused, a signature for one endpoint fails on another, and comparisons do not stop early. Each direction has its own secret.
- **No secrets in code or workflow files.** The exported JSON only names the credentials. Workflows cannot read the n8n container's environment.
- **Input is checked on the server:** real calendar dates, text lengths, maximum loan length, and strict bodies on the endpoints for n8n.

## Data minimization

- The public list returns tool names and categories, nothing else. No ids.
- Neighbors see each other's first name, never an email address.
- A webhook carries one recipient, the tool and the dates. It does not name the other person.
- Emails and names are not stored in `automationEvents`, and error messages saved there are generic.
- n8n keeps no data from successful runs and deletes failed runs after three days. Diagnostics are off.

## Choices worth knowing

- Only the owner can confirm a return, because the owner has the tool back.
- Dates are calendar days in UTC. A loan is overdue the day after its last day. An overdue tool stays booked until it is returned.
- "Available" means the tool is not out today. It can still be booked for later days that are free.
- Deleted listings are hidden, not erased, so past loans keep their tool name.
- Delivery is "at least once" at the edge: if n8n stops in the moment between sending an email and recording it, that email can go out twice.
- A reminder that is claimed but never reported stays "sending" for that day. Run the workflow again after 30 minutes, or let the next day's run send a new one.

## What I would change for production

1. **Hosting:** Convex cloud, n8n behind HTTPS with a Postgres database and queue mode, and the n8n editor reachable only by the team.
2. **Email:** a real provider with an idempotency key, bounce handling and an unsubscribe choice.
3. **Accounts:** a Clerk webhook so profile changes and deleted accounts reach Convex without a new sign-in, plus a way to delete a person's data.
4. **Limits:** rate limits on listings and requests, and pagination instead of the current cap of 200 rows.
5. **Secrets:** a secret manager, and support for two valid secrets at once so they can be rotated without downtime.
6. **Audit log:** who changed a role, removed a listing or marked a lender as trusted.
7. **Monitoring:** error tracking, an alert when the daily run does not happen at all, and browser tests in CI.
8. **Time zones:** local days and reminder hours per neighborhood.
