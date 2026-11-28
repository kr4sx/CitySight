-- pg_net 0.19.5 grants PUBLIC all privileges on its transient request queue.
-- The owner-run scheduler queues a bearer header. Limit access before enabling it.
revoke all privileges on table net.http_request_queue
  from public, anon, authenticated, service_role;
