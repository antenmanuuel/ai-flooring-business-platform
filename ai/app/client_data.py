"""A logged-in client's own projects, read from the Spring Boot client API, for the client assistant.

Like the admin assistant, it forwards the client's login cookie and never has access of its own, so
Spring Boot decides who the caller is and only ever returns that client's requests (401/403 otherwise).
The data is fetched fresh for each question and put in the prompt as text.
"""

import asyncio

import httpx

from .admin_data import _day, _money, format_room

MAX_REQUESTS = 20  # newest first

# How each status is explained to the client (matches the wording on their dashboard).
STATUS = {
    "pending": "Under review (Anna is preparing a quote)",
    "quoted": "Quote ready",
    "countered": "Waiting for Anna (you asked for changes to the quote)",
    "accepted": "Accepted",
    "rejected": "Declined",
    "canceled": "Canceled",
}


class ClientAccessError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class ClientDataSource:
    def __init__(self, base_url: str, transport: httpx.AsyncBaseTransport | None = None):
        self.base_url = base_url.rstrip("/")
        self.transport = transport  # tests pass a mock transport

    async def snapshot(self, token: str) -> str:
        """The client's quote requests, with rooms, as text. Raises ClientAccessError if Spring Boot says
        the cookie isn't a logged-in client."""
        async with httpx.AsyncClient(
            base_url=self.base_url, cookies={"token": token}, timeout=10, transport=self.transport
        ) as client:
            summaries = (await self._get(client, "/requests"))["requests"]
            details = await asyncio.gather(
                *(self._get(client, f"/requests/{r['id']}") for r in summaries[:MAX_REQUESTS])
            )
        return format_client_requests(details, total=len(summaries))

    @staticmethod
    async def _get(client: httpx.AsyncClient, path: str):
        response = await client.get(path)
        if response.status_code in (401, 403):
            message = response.json().get("error", "Clients only.") if response.content else "Clients only."
            raise ClientAccessError(response.status_code, message)
        response.raise_for_status()
        return response.json()


QUOTE_STATUS = {
    "sent": "waiting for your answer",
    "accepted": "accepted",
    "declined": "declined",
    "countered": "you asked for changes",
    "replaced": "replaced by a newer quote",
    "withdrawn": "withdrawn",
}
ORDER_STATUS = {
    "unscheduled": "being scheduled (Anna will email the date)",
    "scheduled": "scheduled",
    "in_progress": "in progress",
    "completed": "completed",
    "canceled": "canceled",
}


def format_client_requests(projects: list[dict], total: int | None = None) -> str:
    """Each project as the client API returns it: {request, quotes, order, invoice} (a bare request also works)."""
    if not projects:
        return "YOUR QUOTE REQUESTS\n(none yet: the client hasn't sent a quote request)"
    total = len(projects) if total is None else total
    lines = [f"YOUR QUOTE REQUESTS (newest first, {len(projects)} of {total})"]
    for project in projects:
        r = project.get("request", project)
        lines.append(
            f"- R-{r['id']} | status {STATUS.get(r['status'], r['status'])} | sent {_day(r.get('createdAt'))} | "
            f"address {r.get('serviceAddress')} | preferred date {r.get('preferredDate') or 'flexible'} | "
            f"budget {_money(r.get('budget'))} | total {r.get('totalArea')} sq ft | photos {len(r.get('photos', []))}"
        )
        lines += [f"    {format_room(room)}" for room in r.get("rooms", [])]
        if r.get("notes"):
            lines.append(f'    notes: "{r["notes"]}"')
        if r.get("declineReason"):
            lines.append(f'    Anna declined it: "{r["declineReason"]}"')
        lines += format_project_progress(project)
    return "\n".join(lines)


MAX_MESSAGES = 3
MAX_MESSAGE_CHARS = 300


def format_project_progress(project: dict) -> list[str]:
    """The latest quote with its lines, the installation, the invoice, and the latest messages with Anna."""
    lines = []
    quotes = project.get("quotes") or []
    if quotes:
        q = quotes[0]
        valid = f", valid until {q['validUntil']}" if q.get("validUntil") and q["status"] == "sent" else ""
        lines.append(
            f"    quote v{q['version']} ({QUOTE_STATUS.get(q['status'], q['status'])}{valid}): "
            f"total {_money(q['total'])} = subtotal {_money(q['subtotal'])} + tax {_money(q['tax'])} ({q['taxRate']}%)"
        )
        lines += [
            f"      {i['description']}: {i['quantity']} {i['unit']} x {_money(i['unitPrice'])} = {_money(i['amount'])}"
            for i in q.get("items", [])
        ]
        if q.get("message"):
            lines.append(f'      Anna\'s message: "{q["message"]}"')
        if len(quotes) > 1:
            lines.append(f"      ({len(quotes) - 1} earlier version(s))")
    order = project.get("order")
    if order:
        when = f" for {order['installDate']}" if order.get("installDate") else ""
        lines.append(
            f"    installation (order O-{order['id']}): {ORDER_STATUS.get(order['status'], order['status'])}{when}"
        )
    invoice = project.get("invoice")
    if invoice:
        due = f", due {invoice['dueDate']}" if invoice.get("dueDate") else ""
        overdue = " (overdue)" if invoice.get("overdue") else ""
        lines.append(
            f"    invoice INV-{invoice['id']}: {_money(invoice['amount'])}, paid {_money(invoice['paid'])}, "
            f"left to pay {_money(invoice['balance'])}{due}{overdue}"
        )
    messages = project.get("messages") or []
    if messages:
        lines.append(f"    messages with Anna: {len(messages)} (latest {min(len(messages), MAX_MESSAGES)} below)")
        for m in messages[-MAX_MESSAGES:]:
            who = "Anna" if m["author"] == "admin" else "the client"
            body = " ".join(m["body"].split())[:MAX_MESSAGE_CHARS]
            lines.append(f'      {_day(m.get("createdAt"))}, from {who}: "{body}"')
    return lines
