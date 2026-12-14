"""In-memory rate limits, and who a request came from."""

import time
from collections import defaultdict, deque

from fastapi import Request

DAY = 86_400


class RateLimiter:
    """N questions per minute and per day, per key (a visitor's IP, a login, or "all" for the whole site). Kept in
    memory: fine for one instance, reset on restart."""

    SWEEP_EVERY = 1000  # checks between clean-ups of keys with no recent questions

    def __init__(
        self,
        per_minute: int,
        per_day: int,
        message: str = "You've asked a lot of questions in a short time. Please try again later.",
    ):
        self.limits = [(60, per_minute), (DAY, per_day)]
        self.message = message
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.checks = 0

    def check(self, key: str) -> str | None:
        """Records a question for this key, or returns why it's refused."""
        now = time.monotonic()
        self.checks += 1
        if self.checks % self.SWEEP_EVERY == 0:
            self.sweep(now)
        hits = self.hits[key]
        while hits and hits[0] < now - DAY:
            hits.popleft()
        for window, limit in self.limits:
            if sum(1 for t in hits if t >= now - window) >= limit:
                return self.message
        hits.append(now)
        return None

    def sweep(self, now: float) -> None:
        """Forgets keys with nothing in the last day, so a stream of new visitors can't grow memory forever."""
        for key in [k for k, hits in self.hits.items() if not hits or hits[-1] < now - DAY]:
            del self.hits[key]


def client_key(request: Request, trusted_proxy_hops: int = 1) -> str:
    """The visitor's IP. Each proxy in front of this service adds the address it received the request from
    to the end of X-Forwarded-For, so with N trusted proxies (TRUSTED_PROXY_HOPS: 1 for nginx or the Vite
    proxy, 2 for a load balancer in front of nginx) the visitor is the Nth entry from the end. Entries
    further left can be made up by the visitor, so they aren't trusted."""
    forwarded = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
    if forwarded and trusted_proxy_hops > 0:
        return forwarded[-min(trusted_proxy_hops, len(forwarded))]
    return request.client.host if request.client else "unknown"
