# Gateway ingress domain timeouts

In **System Settings → Gateway → Ingress domain timeouts**, add an exact domain
and a positive whole number of seconds. For example, give `a.demo.com` 120
seconds. Requests to `b.demo.com` and other domains without an entry use the
existing gateway timeouts. Removing a rule restores those timeouts for the
domain. Rules match normalized DNS names exactly, including lowercase and
internationalized ASCII forms. A port, path or wildcard is invalid in a rule.

The admin settings API stores the list as `gateway_ingress_timeouts` with
`domain` and `timeout_seconds` per entry. An empty list clears the rules. An
omitted field or JSON null preserves the stored rules. Duplicate normalized
names or invalid timeouts reject the update. The saving instance refreshes its
policy on the next request. Other replicas refresh their local lookup within
30 seconds during normal operation.

HTTP requests use elapsed time at the gateway from receipt of the headers.
The deadline includes upload, admission, queueing, retries and response writes.
SSE data and keepalives leave the deadline fixed. A timeout closes the HTTP/1
connection or resets the individual HTTP/2 stream, including when the gateway
is waiting to send the first response byte. A reverse proxy can translate an
origin disconnect into its own error response. Test from the public endpoint
and configure the proxy to avoid retries that mask the disconnect.

Responses WebSocket connections take a rule snapshot and use a fresh deadline
for each `response.create` turn. Retries reuse the active turn's deadline.
A timed-out turn closes the Responses WebSocket. A Live sideband connection is
one gateway request and uses the total request deadline.

Accepted Anthropic non-stream Messages, Chat Completions and Responses attempts
use an independent settlement context after client disconnect. The existing
15-minute total bound and the per-attempt drain budget both apply; the latter
uses the positive `gateway.stream_data_interval_timeout` or 180 seconds when
idle detection is disabled. Traffic cannot restart either budget. The v0.2.30
sync does not add `gateway.non_stream_client_disconnect_timeout`. A gateway
ingress deadline remains neutral for disconnect-risk accounting while observed
usage on an already sent attempt remains eligible for settlement.

Raw Chat streams and Responses or Messages backed by Chat observe client
cancellation even when the upstream is silent. The gateway stops writing to
the client and continues to collect usage on the accepted attempt. The
configured positive stream data interval still limits the gap between reads.
With the idle timer disabled, a 180-second read interval applies only after
disconnect. A stalled drain releases the upstream and retains partial usage
without counting an upstream timeout or starting a new attempt.

Preserve the public authority in the upstream `Host`, as shown in
[Edge and HTTP Ingress Security](../deploy/EDGE_SECURITY.md). For requests whose
`Host` does not yield a DNS name, the gateway can use a single
`X-Forwarded-Host` value from a directly connected `server.trusted_proxies`
peer. Configure that proxy to overwrite the forwarded header from its
validated public authority.

New records show the ingress domain in the **Endpoints** column of both usage
views. A historical record without a domain displays an em dash. Gateway
deadlines emit `gateway.ingress_domain_timeout` in server logs and do not
increment the user disconnect streak. Existing bounded upstream billing
drains can still collect usage for the attempt that was already sent.
