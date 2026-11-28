# Assistant turn protocol

The protected preview uses a server-only OpenAI Chat Completions request to select one dashboard action at a time. The browser executes the registered CitySight handler, including the same mathematical and data APIs as the dashboard. The browser sends the handler result back before the server chooses a dependent step. The public production flag always resolves to disabled.

## Requests and receipts

`POST /api/assistant/turn` accepts same-origin JSON with the `X-Citysight-Assistant: turn` request header. A new turn contains `message`, `context` and optionally six recent `history` entries. Subsequent requests carry the server-issued `continuation`, the current `context` and either a `result` or a confirmation `decision`. The response is newline-delimited JSON. `progress` identifies work in progress, `tool` supplies validated arguments, `text` delivers sections of the grounded reply and `done` supplies the full terminal message. `Cache-Control: private, no-store` applies throughout.

A server-only HMAC authenticates the stateless continuation and binds it to the browser’s HttpOnly, same-site session cookie. The authenticated fields include the originating turn, exact tool and arguments, ticket phase, dashboard scope, expiry and a fresh random nonce. The token is readable by its own browser. It contains bounded conversation context and tool results. The server never puts provider keys or database credentials in it. The database consumes each nonce exactly once, including when requests race.

Actions requiring approval first return a proposal without a work grant. The panel asks the user to approve the displayed action and arguments. Approval checks the same area, snapshot, page and selected scenario, consumes the proposal, reserves work and issues an execution receipt. A result cannot stand in for approval. Cancellation consumes the proposal without dispatching work. The browser also checks for dashboard changes while a model request or approval is pending.

The browser sends the actual result of its registered handler. The server treats received text, labels, observations and history as untrusted data. It validates action arguments against the shared schema, checks proposed coordinates against explicit user input or returned coordinates and uses a constrained terminal reason instead of displaying free-form provider output. Numeric evaluation summaries copy bounded numeric fields from the dashboard result. Signed continuations protect orchestration integrity. Authenticating a report for a third party would additionally require attesting to the engine response independently of the user's browser.

## Limits and recovery

| Limit | Value |
| --- | --- |
| Request body and read time | 64,000 bytes, 5 seconds |
| User request and history | 1,500 characters, six messages of up to 512 characters |
| Context and tool result | 6,144 and 6,400 UTF-8 bytes respectively |
| User turn | Up to eight model calls, seven executed actions and ten minutes total |
| One assistant HTTP round | 45 seconds after parsing and admission, provider timeout 30 seconds |
| One model call | Up to 32,768 conservatively estimated input tokens and 450 output tokens |
| Tool catalogue | All registered dashboard tools and one terminal response |
| Maximum accepted provider response | 64,000 bytes |

The model receives the complete executable catalogue on each call. The current user request is a separate natural-language message. Prior actions and their receipts use ordered assistant/tool messages. When the conservative input ceiling is approached, the server trims older state while retaining the user request and all available action schemas. The application reserves a worst-case charge in the persistent $5 ledger before each single provider request. The request uses the standard service tier and disables provider storage. A missing key provides a deterministic dashboard explanation. A denied reservation prevents the paid request. Ambiguous usage retains the hold. An unexpected reported model or service tier freezes further paid calls for operator review. Abandoning an action stops subsequent steps. Work leases expire automatically and retain the rate debit.

The pinned model is `gpt-4.1-mini-2025-04-14`. Published standard prices checked on 28 November 2026 were USD 0.40 per million input tokens and USD 1.60 per million output tokens. Accounting conservatively prices cached input at the standard input rate. OpenAI lists this snapshot as deprecated with a retirement date of 14 January 2027. Changing the snapshot requires reviewing pricing, limits and tool behavior before changing the ledger. The application never silently switches to another paid model. [Model and pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini) · [Retirement schedule](https://developers.openai.com/api/docs/deprecations) · [Function calling](https://developers.openai.com/api/docs/guides/function-calling)

## Reproduction

Run `npx tsx --test tests/assistant/turn.test.ts` for the real route with in-process provider and ledger fixtures. The test exercises same-origin enforcement, production disabling, missing-key fallback, admission and settlement ordering, forged signatures, cross-session and repeated receipts, scope changes during approval, refusal of unknown actions and invented coordinates, budget exhaustion, bounded loops and exact engine-grounded summary formatting. It sends no requests to a real provider. Deployment, provider billing and hosted database acceptance are recorded separately.
