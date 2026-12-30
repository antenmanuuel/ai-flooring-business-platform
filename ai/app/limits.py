"""In-memory rate limits, and who a request came from."""

import base64
import binascii
import json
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
        return check_all([(self, key)])

    def refused(self, key: str, now: float) -> str | None:
        """Why a question for this key would be refused now, without recording anything."""
        self.checks += 1
        if self.checks % self.SWEEP_EVERY == 0:
            self.sweep(now)
        hits = self.hits[key]
        while hits and hits[0] < now - DAY:
            hits.popleft()
        for window, limit in self.limits:
            if sum(1 for t in hits if t >= now - window) >= limit:
                return self.message
        return None

    def record(self, key: str, now: float) -> None:
        self.hits[key].append(now)

    def sweep(self, now: float) -> None:
        """Forgets keys with nothing in the last day, so a stream of new visitors can't grow memory forever."""
        for key in [k for k, hits in self.hits.items() if not hits or hits[-1] < now - DAY]:
            del self.hits[key]


def check_all(checks: list[tuple["RateLimiter", str]]) -> str | None:
    """Checks several limits for one question; it's recorded against each only if all of them allow it, so a
    question refused by one limit (say the site-wide daily cap) doesn't use up the others."""
    now = time.monotonic()
    for limiter, key in checks:
        refused = limiter.refused(key, now)
        if refused:
            return refused
    for limiter, key in checks:
        limiter.record(key, now)
    return None


def login_subject(token: str) -> str | None:
    """Who a login token belongs to (its "sub", the client id), for rate limits. The signature isn't checked here:
    only call this after Spring Boot accepted the token, which proves it's genuine."""
    try:
        payload = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return str(claims["sub"])
    except (IndexError, KeyError, TypeError, ValueError, binascii.Error):
        return None


def client_key(request: Request, trusted_proxy_hops: int = 1) -> str:
    """The visitor's IP. Each proxy in front of this service adds the address it received the request from
    to the end of X-Forwarded-For, so with N trusted proxies (TRUSTED_PROXY_HOPS: 1 for nginx or the Vite
    proxy, 2 for a load balancer in front of nginx) the visitor is the Nth entry from the end. Entries
    further left can be made up by the visitor, so they aren't trusted."""
    forwarded = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
    if forwarded and trusted_proxy_hops > 0:
        return forwarded[-min(trusted_proxy_hops, len(forwarded))]
    return request.client.host if request.client else "unknown"
