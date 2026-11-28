import { InputError } from "../../optimization/spatial";
import { InvalidArea } from "./geography";

const messages = {
  busy: "Another area is being prepared. Open a prepared area now or try again when acquisition is available.",
  cooldown:
    "There is a short pause between new area requests. Open a prepared area now or try again after the pause.",
  provider:
    "A data provider has asked CitySight to pause new requests. Prepared areas remain available.",
  client_limit:
    "This client's acquisition allowance has been reached. Open a prepared area now or retry after the allowance renews.",
  project_limit:
    "CitySight's shared acquisition allowance has been reached. Open a prepared area now or retry after the allowance renews.",
  storage: "CitySight's shared area storage is full. Choose a prepared area.",
  snapshot_limit:
    "CitySight has reached its stored area limit. Choose a prepared area.",
};

type Reason = keyof typeof messages;
type Provider = "osm" | "traffy";
export interface AreaThrottle {
  state: "throttled";
  reason: Reason;
  retryAfterSeconds?: number;
  provider?: Provider;
}
export class AreaPolicyError extends InputError {
  constructor(readonly detail: AreaThrottle) {
    const source =
      detail.provider === "osm" ? "OpenStreetMap" : "Traffy Fondue";
    super(
      detail.reason === "provider" && detail.provider
        ? source +
            " has asked CitySight to pause new requests. Prepared areas remain available."
        : messages[detail.reason],
      429,
    );
  }
}

export function acquisitionErrorResponse(error: unknown): Response {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (error instanceof AreaPolicyError) {
    const { reason, retryAfterSeconds, provider } = error.detail;
    if (retryAfterSeconds !== undefined)
      headers.set("Retry-After", String(retryAfterSeconds));
    return Response.json(
      { error: error.message, reason, retryAfterSeconds, provider },
      { status: 429, headers },
    );
  }
  const status =
    error instanceof InvalidArea
      ? 400
      : error instanceof InputError
        ? error.status
        : 503;
  const message =
    error instanceof InvalidArea || error instanceof InputError
      ? error.message
      : "CitySight could not complete the area request. Open a prepared area or try again later.";
  return Response.json({ error: message }, { status, headers });
}
