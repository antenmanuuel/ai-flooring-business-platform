import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient
from test_api import parse_sse

from app.admin_data import AdminAccessError, AdminDataSource, format_overview
from app.main import create_app
from app.rag import AdminAssistant, Assistant

ADMIN_TOKEN = "admin-token"

# What the Spring Boot admin API returns (same JSON field names).
SPRING = {
    "/api/admin/overview": {
        "greeting": "Good evening",
        "firstName": "Anna",
        "stats": {"newRequests": 1, "openQuotes": 0, "activeOrders": 0, "unpaidBills": 0},
        "pendingSignups": [{"id": 7, "firstName": "Jane", "lastName": "Smith"}],
        "newRequests": [{"id": 1002, "firstName": "John", "lastName": "Doe"}],
    },
    "/api/admin/requests": {
        "requests": [
            {
                "id": 1002,
                "status": "pending",
                "createdAt": "2026-11-21T20:38:26Z",
                "serviceAddress": "4521 Woodward Ave, Detroit, MI 48201",
                "preferredDate": "2027-01-15",
                "budget": 4500.00,
                "notes": "Please match the hallway trim.",
                "totalArea": 312.00,
                "photos": ["/api/uploads/requests/a.jpg"],
                "client": {
                    "id": 5,
                    "firstName": "John",
                    "lastName": "Doe",
                    "email": "john@demo.com",
                    "phone": "(313) 555-0187",
                },
                "rooms": [
                    {
                        "id": 3,
                        "name": "Living room",
                        "productName": "Natural White Oak",
                        "unitPrice": 7.50,
                        "pricingUnit": "sq ft",
                        "length": 18.00,
                        "width": 14.00,
                        "area": 252.00,
                        "currentFlooring": "Carpet",
                        "removeExisting": True,
                        "pattern": "Straight",
                    },
                    {
                        "id": 4,
                        "name": "Hallway",
                        "productName": "Natural White Oak",
                        "unitPrice": 7.50,
                        "pricingUnit": "sq ft",
                        "length": None,
                        "width": None,
                        "area": 60.00,
                        "currentFlooring": "Tile",
                        "removeExisting": False,
                        "pattern": "Straight",
                    },
                ],
            }
        ]
    },
    "/api/admin/clients": {
        "clients": [
            {
                "id": 5,
                "firstName": "John",
                "lastName": "Doe",
                "email": "john@demo.com",
                "phone": "(313) 555-0187",
                "address": "4521 Woodward Ave",
                "city": "Detroit",
                "state": "MI",
                "status": "active",
                "createdAt": "2026-11-21T20:38:26Z",
            },
        ]
    },
    "/api/admin/products": [
        {
            "productId": 2,
            "name": "Natural White Oak",
            "description": None,
            "category": "Hardwood",
            "manufacturer": "Bruce",
            "style": "Solid plank",
            "color": "Natural",
            "unitPrice": 7.50,
            "pricingUnit": "sq ft",
            "dimensions": None,
            "coveragePerBox": None,
            "imageUrl": None,
        },
    ],
    "/api/admin/orders": {
        "orders": [
            {
                "id": 3001,
                "requestId": 1001,
                "status": "scheduled",
                "installDate": "2026-12-15",
                "notes": "Bring the oak trim",
                "total": 5342.40,
                "clientName": "John Doe",
                "serviceAddress": "4521 Woodward Ave",
                "invoiceId": 5001,
            }
        ]
    },
    "/api/admin/invoices": {
        "invoices": [
            {
                "id": 5001,
                "requestId": 1001,
                "clientName": "John Doe",
                "amount": 5342.40,
                "paid": 500.00,
                "balance": 4842.40,
                "status": "partial",
                "dueDate": "2026-12-31",
                "overdue": False,
            },
            {
                "id": 5000,
                "requestId": 1000,
                "clientName": "Jane Smith",
                "amount": 900.00,
                "paid": 900.00,
                "balance": 0,
                "status": "paid",
                "dueDate": None,
                "overdue": False,
            },
        ]
    },
}


def fake_spring(request: httpx.Request) -> httpx.Response:
    """Answers like Spring Boot: 401 without a cookie, 403 for a non-admin, data for the admin."""
    token = request.headers.get("cookie", "").removeprefix("token=")
    if not token:
        return httpx.Response(401, json={"error": "Not logged in."})
    if token != ADMIN_TOKEN:
        return httpx.Response(403, json={"error": "Admins only."})
    if request.url.path == "/api/admin/requests":
        assert request.url.params["limit"] == "40"  # only the newest requests are fetched
    return httpx.Response(200, json=SPRING[request.url.path])


@pytest.fixture
def source():
    return AdminDataSource("http://spring/api/admin", transport=httpx.MockTransport(fake_spring))


@pytest.fixture
def admin_client(settings, store, retriever, fake_llm, source):
    app = create_app(settings)
    app.state.store = store
    app.state.retriever = retriever
    app.state.assistant = Assistant(retriever, fake_llm)
    app.state.admin_assistant = AdminAssistant(retriever, fake_llm)
    app.state.admin_source = source
    with TestClient(app) as client:
        yield client


def test_snapshot_summarizes_the_live_data(source):
    text = asyncio.run(source.snapshot(ADMIN_TOKEN))
    assert "New requests waiting for a first quote: 1 (R-1002 from John Doe)" in text
    assert "Sign-ups waiting for approval: Jane Smith (C7)" in text
    assert "O-3001 for R-1001 | scheduled | installation 2026-12-15 | John Doe" in text
    assert 'your notes: "Bring the oak trim"' in text
    # Only invoices with money owed, with the total.
    assert "INVOICES WITH MONEY OWED (1, $4,842.40 in total)" in text
    assert "INV-5001 for R-1001 | John Doe | $5,342.40, paid $500.00, owed $4,842.40 | due 2026-12-31" in text
    assert "INV-5000" not in text
    assert "R-1002 | status pending | sent 2026-11-21 | client John Doe (C5, john@demo.com, (313) 555-0187)" in text
    assert "budget $4,500.00 | total 312.0 sq ft | photos 1" in text
    assert (
        "room Living room: Natural White Oak ($7.50/sq ft), 18.0 x 14.0 ft, 252.0 sq ft, pattern Straight, "
        "current floor Carpet, remove existing" in text
    )
    assert "room Hallway: Natural White Oak ($7.50/sq ft), 60.0 sq ft" in text
    assert 'notes from client: "Please match the hallway trim."' in text
    assert "C5 John Doe | active | john@demo.com" in text
    assert "Natural White Oak | Hardwood | Bruce Solid plank, Natural | $7.50/sq ft" in text


def test_snapshot_refuses_a_non_admin(source):
    with pytest.raises(AdminAccessError) as err:
        asyncio.run(source.snapshot("client-token"))
    assert err.value.status == 403 and str(err.value) == "Admins only."


def test_admin_prompt_holds_the_data_and_rules(retriever, fake_llm):
    system = AdminAssistant(retriever, fake_llm).build_messages("Hi", [], "[1] FAQ", data="QUOTE REQUESTS\n- R-1002")[0]
    fixed, guides = system.content
    # The rules and the data come first and are cached; the guides change with each question.
    assert "never invent requests" in fixed["text"] and "can't change anything" in fixed["text"]
    assert "BUSINESS DATA (live)\nQUOTE REQUESTS\n- R-1002" in fixed["text"]
    assert fixed["cache_control"] == {"type": "ephemeral"}
    assert guides == {"type": "text", "text": "GUIDES\n[1] FAQ"}


def test_admin_chat_streams_for_the_admin(admin_client):
    admin_client.cookies.set("token", ADMIN_TOKEN)
    response = admin_client.post("/api/assistant/admin/chat", json={"message": "What needs my attention?"})
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert events[0][0] == "sources" and events[-1][0] == "done"


def test_admin_chat_needs_a_login(admin_client):
    response = admin_client.post("/api/assistant/admin/chat", json={"message": "Hi"})
    assert response.status_code == 401 and response.json()["detail"] == "Not logged in."


def test_admin_chat_refuses_clients(admin_client):
    admin_client.cookies.set("token", "client-token")
    response = admin_client.post("/api/assistant/admin/chat", json={"message": "Show me all clients"})
    assert response.status_code == 403 and response.json()["detail"] == "Admins only."


def test_overview_lists_unread_messages_and_the_inbox():
    text = format_overview(
        {
            "stats": {},
            "unreadMessages": [{"requestId": 1004, "firstName": "Maria", "lastName": "Garcia", "count": 2}],
            "contactMessages": [{"id": 7, "name": "Pat"}],
        }
    )
    assert "Projects with client messages Anna hasn't read: R-1004 from Maria Garcia (2)" in text
    assert "Contact form messages not yet handled (Inbox page): Pat" in text
    assert "Sign-ups waiting for approval: none" in format_overview({"stats": {}})
