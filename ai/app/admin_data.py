"""Live business data for the admin assistant, read from the Spring Boot admin API.

The assistant never gets its own access: it forwards the admin's login cookie, so Spring Boot decides
whether the caller is an admin (401/403 otherwise). The data is fetched fresh for each question and
summarized as text: it's small, changes constantly, and must be exact, so it's put in the prompt
rather than embedded in ChromaDB.
"""

import asyncio

import httpx

MAX_REQUESTS = 40  # newest first
MAX_CLIENTS = 150


async def gather_or_cancel(*coroutines):
    """Like asyncio.gather, but if one call fails the others are cancelled (and awaited) before the error is raised,
    so nothing keeps running against a closed HTTP client."""
    tasks = [asyncio.ensure_future(c) for c in coroutines]
    try:
        return await asyncio.gather(*tasks)
    except BaseException:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        raise


def error_message(response: httpx.Response, default: str) -> str:
    """The "error" from Spring Boot's JSON error body, or `default` if there's no JSON body."""
    try:
        return response.json().get("error", default)
    except (ValueError, AttributeError):
        return default


class AdminAccessError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class AdminDataSource:
    def __init__(self, base_url: str, transport: httpx.AsyncBaseTransport | None = None):
        self.base_url = base_url.rstrip("/")
        self.transport = transport  # tests pass a mock transport

    async def snapshot(self, token: str) -> str:
        """The overview, requests, clients and products as text. Raises AdminAccessError if Spring
        Boot says the cookie isn't a logged-in admin."""
        async with httpx.AsyncClient(
            base_url=self.base_url, cookies={"token": token}, timeout=10, transport=self.transport
        ) as client:
            # Only the newest requests: the list grows every week, and older ones don't fit in a prompt anyway.
            overview, requests, clients, products, orders, invoices = await gather_or_cancel(
                self._get(client, "/overview"),
                self._get(client, "/requests", params={"limit": MAX_REQUESTS}),
                self._get(client, "/clients"),
                self._get(client, "/products"),
                self._get(client, "/orders"),
                self._get(client, "/invoices"),
            )
        return "\n\n".join(
            [
                format_overview(overview),
                format_requests(requests["requests"]),
                format_orders(orders["orders"]),
                format_invoices(invoices["invoices"]),
                format_clients(clients["clients"]),
                format_products(products),
            ]
        )

    @staticmethod
    async def _get(client: httpx.AsyncClient, path: str, params: dict | None = None):
        response = await client.get(path, params=params)
        if response.status_code in (401, 403):
            message = error_message(response, "Admins only.")
            raise AdminAccessError(response.status_code, message)
        response.raise_for_status()
        return response.json()


def _name(person: dict) -> str:
    return f"{person.get('firstName', '')} {person.get('lastName', '')}".strip()


def _money(value) -> str:
    return f"${float(value):,.2f}" if value is not None else "none given"


def _day(timestamp: str | None) -> str:
    return (timestamp or "")[:10]


def format_overview(o: dict) -> str:
    stats = o.get("stats", {})
    signups = ", ".join(f"{_name(s)} (C{s['id']})" for s in o.get("pendingSignups", [])) or "none"
    new = ", ".join(f"R-{r['id']} from {_name(r)}" for r in o.get("newRequests", [])) or "none"
    unread = (
        ", ".join(f"R-{m['requestId']} from {_name(m)} ({m['count']})" for m in o.get("unreadMessages", [])) or "none"
    )
    inbox = ", ".join(m["name"] for m in o.get("contactMessages", [])) or "none"
    return (
        "OVERVIEW\n"
        f"New requests waiting for a first quote: {stats.get('newRequests', 0)} ({new})\n"
        f"Quotes waiting for the client's answer: {stats.get('openQuotes', 0)}\n"
        f"Orders not yet completed: {stats.get('activeOrders', 0)}\n"
        f"Invoices with money still owed: {stats.get('unpaidBills', 0)}\n"
        f"Sign-ups waiting for approval: {signups}\n"
        f"Projects with client messages Anna hasn't read: {unread}\n"
        f"Contact form messages not yet handled (Inbox page): {inbox}"
    )


MAX_ORDERS = 40


def format_orders(orders: list[dict]) -> str:
    """Open orders first (as the API sorts them), soonest installation first."""
    if not orders:
        return "ORDERS\n(none yet: an order is created when a client accepts a quote)"
    lines = [f"ORDERS (open ones first, {min(len(orders), MAX_ORDERS)} of {len(orders)})"]
    for o in orders[:MAX_ORDERS]:
        invoice = f" | invoice INV-{o['invoiceId']}" if o.get("invoiceId") else " | not invoiced"
        lines.append(
            f"- O-{o['id']} for R-{o['requestId']} | {o['status']} | "
            f"installation {o.get('installDate') or 'not scheduled'} | {o.get('clientName')} | "
            f"{o.get('serviceAddress')} | {_money(o.get('total'))}{invoice}"
        )
        if o.get("notes"):
            lines.append(f'    your notes: "{o["notes"]}"')
    return "\n".join(lines)


def format_invoices(invoices: list[dict]) -> str:
    """Invoices with money still owed (paid and void ones are left out)."""
    owed = [i for i in invoices if i["status"] in ("unpaid", "partial")]
    if not owed:
        return "INVOICES WITH MONEY OWED\n(none)"
    total = sum(float(i["balance"]) for i in owed)
    lines = [f"INVOICES WITH MONEY OWED ({len(owed)}, {_money(total)} in total)"]
    for i in owed:
        due = f" | due {i['dueDate']}" if i.get("dueDate") else ""
        lines.append(
            f"- INV-{i['id']} for R-{i['requestId']} | {i.get('clientName')} | {_money(i['amount'])}, "
            f"paid {_money(i['paid'])}, owed {_money(i['balance'])}{due}{' | OVERDUE' if i.get('overdue') else ''}"
        )
    return "\n".join(lines)


def format_requests(requests: list[dict]) -> str:
    if not requests:
        return "QUOTE REQUESTS\n(none yet)"
    lines = [f"QUOTE REQUESTS (the newest {min(len(requests), MAX_REQUESTS)}, newest first)"]
    for r in requests[:MAX_REQUESTS]:
        c = r.get("client") or {}
        lines.append(
            f"- R-{r['id']} | status {r['status']} | sent {_day(r.get('createdAt'))} | "
            f"client {_name(c)} (C{c.get('id')}, {c.get('email')}, {c.get('phone')}) | "
            f"address {r.get('serviceAddress')} | preferred date {r.get('preferredDate') or 'flexible'} | "
            f"budget {_money(r.get('budget'))} | total {r.get('totalArea')} sq ft | photos {len(r.get('photos', []))}"
        )
        lines += [f"    {format_room(room)}" for room in r.get("rooms", [])]
        if r.get("notes"):
            lines.append(f'    notes from client: "{r["notes"]}"')
    return "\n".join(lines)


def format_room(room: dict) -> str:
    size = f"{room['length']} x {room['width']} ft, " if room.get("length") and room.get("width") else ""
    return (
        f"room {room['name']}: {room['productName']} ({_money(room['unitPrice'])}/{room['pricingUnit']}), "
        f"{size}{room['area']} sq ft, pattern {room['pattern']}, "
        f"current floor {room.get('currentFlooring') or 'not given'}"
        f"{', remove existing' if room.get('removeExisting') else ''}"
    )


def format_clients(clients: list[dict]) -> str:
    if not clients:
        return "CLIENTS\n(none yet)"
    lines = [f"CLIENTS ({min(len(clients), MAX_CLIENTS)} of {len(clients)})"]
    for c in clients[:MAX_CLIENTS]:
        place = ", ".join(p for p in (c.get("city"), c.get("state")) if p)
        lines.append(
            f"- C{c['id']} {_name(c)} | {c['status']} | {c.get('email')} | {c.get('phone')} | {place} | "
            f"registered {_day(c.get('createdAt'))}"
        )
    return "\n".join(lines)


def format_products(products: list[dict]) -> str:
    if not products:
        return "PRODUCTS\n(none yet)"
    lines = ["PRODUCTS"]
    for p in products:
        extra = f", {float(p['coveragePerBox']):g} sq ft/box" if p.get("coveragePerBox") else ""
        lines.append(
            f"- {p['name']} | {p['category']} | {p['manufacturer']} {p['style']}, {p['color']} | "
            f"{_money(p['unitPrice'])}/{p['pricingUnit']}{extra}"
        )
    return "\n".join(lines)
