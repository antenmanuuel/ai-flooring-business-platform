# FloorWise AI

An AI-powered platform for flooring sales and installation businesses, shown here running the website of an example business, Anna Flooring.

Clients request quotes for their rooms, get an itemized quote, accept it, message Anna about the project, and follow their installation and invoice online (and print both). Anna, the owner, runs the business from a dashboard: quotes, an installation calendar, bills, clients (including phone customers she adds herself), a contact form inbox, products and reports. Two AI assistants (RAG with LangChain, ChromaDB and Claude) answer questions from the business's guides and each user's own data.

React · Spring Boot 4 (Java 25) · MySQL · Python (FastAPI, LangChain, ChromaDB) · Claude · Docker

## Demo

[![Watch the demo video](.github/images/demo-poster.png)](.github/images/demo.mp4)

Click the picture to watch the walkthrough: a client requests a quote, Anna prices it, schedules the installation and records the payment, and the AI assistants answer a visitor, the client and Anna.

## Screenshots

The screenshots show demo data with made-up clients. They go through the site in the order you use it.

### Create an account

<table>
<tr>
<td width="50%" valign="top"><img src=".github/images/home.png" alt="Open the site"><br><sub><b>1.</b> Open the site</sub></td>
<td width="50%" valign="top"><img src=".github/images/home-materials.png" alt="Browse the catalog and prices"><br><sub><b>2.</b> Browse the catalog and prices</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src=".github/images/register.png" alt="Register as a client"><br><sub><b>3.</b> Register as a client</sub></td>
<td width="50%" valign="top"><img src=".github/images/admin-clients.png" alt="Anna approves the new account"><br><sub><b>4.</b> Anna approves the new account</sub></td>
</tr>
</table>

### Request a quote

<table>
<tr>
<td width="50%" valign="top"><img src=".github/images/login.png" alt="Log in"><br><sub><b>5.</b> Log in</sub></td>
<td width="50%" valign="top"><img src=".github/images/client-dashboard.png" alt="The dashboard shows your projects, orders and bills"><br><sub><b>6.</b> The dashboard shows your projects, orders and bills</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src=".github/images/client-request.png" alt="Choose Request a quote, then add rooms and flooring"><br><sub><b>7.</b> Choose Request a quote, then add rooms and flooring</sub></td>
<td width="50%" valign="top"><img src=".github/images/admin-overview.png" alt="Anna sees the new request on her overview"><br><sub><b>8.</b> Anna sees the new request on her overview</sub></td>
</tr>
</table>

### Agree on the price

<table>
<tr>
<td width="50%" valign="top"><img src=".github/images/admin-quote-builder.png" alt="Anna opens the request and writes the quote"><br><sub><b>9.</b> Anna opens the request and writes the quote</sub></td>
<td width="50%" valign="top"><img src=".github/images/client-quote.png" alt="The client accepts it, asks for changes or declines"><br><sub><b>10.</b> The client accepts it, asks for changes or declines</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src=".github/images/print-quote.png" alt="Either side can print the quote"><br><sub><b>11.</b> Either side can print the quote</sub></td>
<td width="50%" valign="top"><img src=".github/images/admin-orders.png" alt="An accepted quote becomes an order"><br><sub><b>12.</b> An accepted quote becomes an order</sub></td>
</tr>
</table>

### Install and get paid

<table>
<tr>
<td width="50%" valign="top"><img src=".github/images/admin-calendar.png" alt="Anna schedules the installation"><br><sub><b>13.</b> Anna schedules the installation</sub></td>
<td width="50%" valign="top"><img src=".github/images/admin-invoice.png" alt="Anna sends the invoice and records payments"><br><sub><b>14.</b> Anna sends the invoice and records payments</sub></td>
</tr>
</table>

### Any time

<details>
<summary>Show 6 more screens: questions, the assistants, the catalog and reports</summary>

<table>
<tr>
<td width="50%" valign="top"><img src=".github/images/contact.png" alt="Visitors can ask a question without an account"><br><sub><b>15.</b> Visitors can ask a question without an account</sub></td>
<td width="50%" valign="top"><img src=".github/images/admin-inbox.png" alt="Anna finds those questions in her inbox"><br><sub><b>16.</b> Anna finds those questions in her inbox</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src=".github/images/assistant-client.png" alt="Clients can ask the assistant about their projects"><br><sub><b>17.</b> Clients can ask the assistant about their projects</sub></td>
<td width="50%" valign="top"><img src=".github/images/assistant-admin.png" alt="Anna can ask hers to draft a payment reminder"><br><sub><b>18.</b> Anna can ask hers to draft a payment reminder</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><img src=".github/images/admin-products.png" alt="Anna keeps the catalog up to date"><br><sub><b>19.</b> Anna keeps the catalog up to date</sub></td>
<td width="50%" valign="top"><img src=".github/images/admin-reports.png" alt="Anna checks how the business is doing"><br><sub><b>20.</b> Anna checks how the business is doing</sub></td>
</tr>
</table>

</details>

## Architecture

<img src=".github/images/architecture.svg" alt="Architecture: the browser reaches an nginx web gateway, which routes to the Spring Boot API server and the FastAPI assistant service, each with its own data stores">

The AI service never reads MySQL. It gets live data from the API server with the user's own cookie, so the API server alone decides who can see what.

## Database schema

<details>
<summary>Show the 13 tables and how they connect</summary>

```mermaid
erDiagram
  Client ||--o{ PasswordReset : "reset links"
  Client ||--o{ Request : sends
  Request ||--o{ RequestRoom : rooms
  Product ||--o{ RequestRoom : "chosen for"
  Request ||--o{ RequestPhoto : photos
  Request ||--o{ RequestMessage : messages
  Request ||--o{ Quote : versions
  Quote ||--o{ QuoteItem : lines
  Request ||--o| WorkOrder : becomes
  Quote ||--o| WorkOrder : "accepted as"
  WorkOrder ||--o{ Invoice : "billed by"
  Invoice ||--o{ Payment : "paid by"

  Client {
    int client_id PK
    varchar email UK
    varchar first_name
    varchar last_name
    varchar password_hash
    enum role
    enum status
  }
  PasswordReset {
    char token_hash PK
    int client_id FK
    timestamp expires_at
  }
  Product {
    int product_id PK
    varchar name
    varchar category
    decimal unit_price
    varchar pricing_unit
    decimal coverage_per_box
  }
  Request {
    int request_id PK
    int client_id FK
    varchar service_address
    date preferred_date
    decimal budget
    enum status
    varchar decline_reason
  }
  RequestRoom {
    int room_id PK
    int request_id FK
    int product_id FK
    varchar name
    decimal area_sqft
    varchar pattern
  }
  RequestPhoto {
    int photo_id PK
    int request_id FK
    varchar image_url
  }
  RequestMessage {
    int message_id PK
    int request_id FK
    enum author
    text body
    timestamp read_at
  }
  Quote {
    int quote_id PK
    int request_id FK
    int version
    enum status
    date valid_until
    decimal total
  }
  QuoteItem {
    int item_id PK
    int quote_id FK
    enum kind
    decimal quantity
    decimal unit_price
    decimal amount
  }
  WorkOrder {
    int order_id PK
    int request_id FK, UK
    int quote_id FK
    enum status
    date install_date
  }
  Invoice {
    int invoice_id PK
    int order_id FK
    decimal amount
    date due_date
    timestamp voided_at
  }
  Payment {
    int payment_id PK
    int invoice_id FK
    decimal amount
    enum method
    date paid_on
  }
  ContactMessage {
    int message_id PK
    varchar name
    varchar email
    text body
    timestamp handled_at
  }
```

The diagram shows the main columns. The full schema is in the Flyway migrations in [server/src/main/resources/db/migration](server/src/main/resources/db/migration). An invoice's paid, partly paid or unpaid status is worked out from its payments, not stored.

</details>

## Requirements

- Node.js 22.9 or newer (runs the website)
- Java (JDK) 25 (runs the Spring Boot server)
- MySQL 8 or newer, running locally
- [uv](https://docs.astral.sh/uv/) (runs the AI assistant, a Python service; it installs the right Python version itself)

You don't need to install Maven. The server is run with npm scripts, which use the included Maven wrapper (`server/mvnw`); it downloads the right Maven version the first time it runs.

## Installing the requirements

**macOS** (using [Homebrew](https://brew.sh)):

```bash
brew install node mysql
brew install --cask temurin@25   # Java JDK 25
brew services start mysql
mysql_secure_installation   # set your MySQL root password
```

**Windows:**

1. Install Node.js (LTS) from https://nodejs.org
2. Install Java JDK 25 (Temurin 25 from https://adoptium.net). Tick the option that sets `JAVA_HOME`.
3. Install MySQL with the MySQL Installer from https://dev.mysql.com/downloads/installer/ and set a root password during setup. MySQL then runs as a Windows service.

**MySQL Workbench** (optional, for viewing the database):

- macOS: `brew install --cask mysqlworkbench`, or download it from https://dev.mysql.com/downloads/workbench/
- Windows: select MySQL Workbench in the MySQL Installer, or download it from https://dev.mysql.com/downloads/workbench/

To connect, create a connection with host `localhost`, port `3306`, user `root` and your MySQL password, then open the `anna_flooring_springboot_db` schema.

Check that all three are installed:

```bash
node -v
java -version
mysql --version
```

## Initial project setup

Do this once, after cloning.

1. Clone the repo:

   ```bash
   git clone https://github.com/antenmanuuel/floorwise-ai.git
   cd floorwise-ai
   ```

2. Copy `server/.env.example` to `server/.env`.
3. In `server/.env`, set `DB_PASSWORD` to your MySQL password and `JWT_SECRET` to a random string. You can generate one with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

4. Create the database, tables and admin account (the first run downloads Maven and the Java libraries, so it takes a few minutes):

   ```bash
   cd server
   npm run db:setup
   ```

5. Install the website's packages:

   ```bash
   cd ../client
   npm install
   ```

## Running the app

From the repo root, start the server, the website and the AI assistant together:

```bash
npm run dev
```

Then open http://localhost:5173. The website forwards `/api/assistant` requests to the AI assistant on http://localhost:8000 and every other `/api` request to the server on http://localhost:5050.

Output from each one is prefixed with `[server]`, `[client]` or `[ai]`. Ctrl+C stops all of them, and if one stops (for example, the server can't start because port 5050 is in use), the others are stopped too.

To run them separately instead, use three terminals:

```bash
cd server && npm run dev   # server, http://localhost:5050
cd client && npm run dev   # website, http://localhost:5173
npm run dev:ai             # AI assistant (from the repo root), http://localhost:8000
```

The ports must be free. If another app is already using 5050, the server won't start; if 5173 is taken, the website moves to another port but still sends its requests to whatever is running on 5050.

The website reloads on save. After changing Java code, stop the server (Ctrl+C) and start it again, or run it from an IDE that rebuilds on save (Spring Boot DevTools then restarts it automatically).

## Editors

The server is edited in IntelliJ IDEA and the website in VS Code. Opening the project folder in VS Code hides `server/` and turns off Java project import (see `.vscode/settings.json`).

## Running the server from IntelliJ IDEA

IntelliJ is for the server only; run the website from a terminal as above.

1. **File → Open** and choose the `server` folder. IntelliJ imports it as a Maven project automatically. If it asks, trust the project.
2. If IntelliJ asks for a JDK, pick 25 (**File → Project Structure → Project → SDK**).
3. Create `server/.env` (see *Initial project setup*).
4. Pick a run configuration from the dropdown at the top right and press Run:

| Run configuration | What it does |
|---|---|
| **Server** | Starts the Spring Boot server (http://localhost:5050) |
| **Database setup** | Creates the database, applies new migrations and creates the admin account if it doesn't exist. Safe to run again |

While **Server** is running, Java changes are applied when you switch away from IntelliJ (or press the Update button in the Run window), and Spring Boot DevTools restarts the server.

The server can't start while something else (such as another copy of the project) is using port 5050.

## Tests

| Suite | Command | What it covers |
|---|---|---|
| Server API tests (JUnit, MockMvc) | `npm test` in `server/` | Registration and login, login limits, logout, products and photos, quote requests and private request photos, changing a request's rooms and photos, quotes and the client's answers, project messages, the contact form and inbox, orders, invoices and payments, reports, Anna's client tools (including adding phone customers) and every email, clients editing their own details, password changes and resets, health checks |
| Website tests (Vitest, React Testing Library) | `npm test` in `client/` | Forms, redirects, the quote estimate, messages, printing, the installation calendar and what each page sends to the server, with the API mocked |
| AI assistant tests (pytest) | `uv run pytest` in `ai/` | Chunking, catalog and guide refreshes, hybrid search, reranking and the cutoff, catalog filters, the prompt and its caching, streaming and token usage, the question log, feedback and report, the eval harness, the admin and client data, the API's limits; with LangChain's fake model and embeddings, so no API key is needed |
| End-to-end tests (Playwright) | `npm run test:e2e` in `client/` | Sign-up and approval, sending a quote request with a photo, changing a password, changing a request and messaging Anna, the contact form inbox, and a whole project from quote to paid invoice, in a real browser |

- The server tests use their own database, `anna_flooring_springboot_test`, created automatically with the MySQL login in `server/.env`. They empty it before each test and refuse to run against a database whose name doesn't end in `_test`.
- The end-to-end tests start their own server (port 5060) and website (port 5180) with their own database, `anna_flooring_springboot_e2e`, so they don't clash with `npm run dev`. Before the first run, install the browser: `npx playwright install chromium` in `client/`.
- GitHub Actions runs the three linters, all four test suites, the website build and the Docker build on every push and pull request (`.github/workflows/ci.yml`).

## How a project works

1. **Request:** a client sends a quote request (rooms, products, sizes, photos), or Anna sends one for a customer who called (Clients, Add client, then New request). While it's waiting, the client can change anything in it (rooms, flooring, photos) or cancel it from its page.
2. **Quote:** Anna opens the request (Quotes page, or R-number links) and writes an itemized quote. It starts from the client's rooms: material with 10% for waste and cuts, installation, and removal where it was asked for. She sets the labor prices and tax and sends it; the client is emailed. A revised quote replaces the open one, and every version is kept.
3. **Answer:** the client accepts, asks for changes (Anna is emailed their message and sends a revision), or declines. Anna can also decline a request, with a reason the client sees.
4. **Order:** accepting creates an order (O-3001...). On the Orders page Anna sets the installation date (the client is emailed it), moves it to in progress and completed, and keeps private notes; the Calendar view shows each month's installations.
5. **Bill:** from the order Anna creates the invoice (INV-5001...) for the quote's total. On the Bills page she records payments as they come in (cash, check, card, bank transfer); it shows as unpaid, partly paid or paid, and overdue after its due date. There are no online payments.
6. **Reports:** requests, quotes, acceptance rate, money billed, received and still owed, by month, plus the most requested products and where orders stand.

Throughout, the client and Anna can message each other on the project's page (each side is emailed, and unread messages show on both dashboards), and either can print the quote or invoice on a letterhead. Visitors without an account use the Contact page, which lands in Anna's Inbox. Clients edit their own contact details on their account page; Anna can edit them too and email a password reset link (she never sees or sets passwords). A client she adds is emailed a link to set their password. Emails go to the server log until SMTP is set up (see *Forgot password*).

## Running with Docker

To run the whole app without installing Java or MySQL, use [Docker Desktop](https://www.docker.com/products/docker-desktop/):

```bash
docker compose up --build     # first time, or after code changes
docker compose down           # stop (data is kept; add -v to delete it)
```

Then open http://localhost:8080. This starts MySQL, a one-time setup step (migrations and the admin account), the server, and the website served by nginx, which forwards `/api` to the server. The database and uploaded photos are kept in Docker volumes.

Before the first run, create a `.env` file next to `compose.yaml` with the two required settings:

```bash
JWT_SECRET=<at least 32 random characters; openssl rand -hex 48 makes one>
ADMIN_PASSWORD=<the admin account's password>
```

Docker has its own database, separate from your local MySQL: only the admin account exists at first. Also set `MYSQL_ROOT_PASSWORD` before running it anywhere public. The same file takes `WEB_PORT`, `ANTHROPIC_API_KEY` and the settings in *Production settings* below.

## AI assistant

There are three AI assistants, all served by a retrieval-augmented generation (RAG) service in `ai/` built with Python, FastAPI, LangChain, ChromaDB and Claude. The public and client chats use Claude Haiku 5.5 and Anna's uses Claude Opus 5.5 (see *Cost* below):

- **Ask Anna Flooring**, for visitors, on every page except the login, sign-up and password forms and the admin dashboard.
- **Ask Anna Flooring for clients**, the same chat for a logged-in client. It also sees that client's own quote requests (read through the client API with their login cookie), so it can answer "What's the status of my request?" It never sees anyone else's.
- **Assistant**, in Anna's admin dashboard. It also sees the live requests, clients, products and overview, read through the admin API with her login cookie, so only a logged-in admin gets any data. It answers questions like "What needs my attention today?" and drafts replies to clients. It can read everything but change nothing.

How the public assistant answers:

1. **Knowledge:** the Markdown guides in `ai/knowledge/` (care, choosing flooring, installation, quotes, using the website, FAQs) are split into chunks by heading, and the live catalog is read from the server's public `GET /api/products`, one document per product.
2. **Indexing:** each chunk is turned into a vector by a small open-source embedding model (`bge-small-en-v1.5`, run locally with FastEmbed, so there's no embeddings bill) and stored in ChromaDB (`ai/.chroma/`).
3. **Retrieval** (`ai/app/retrieval.py`): each question is searched two ways, by meaning in ChromaDB and by exact words with BM25 keyword search (better for product names and terms like "herringbone"). The two lists are merged with reciprocal rank fusion, then a small local cross-encoder (`ms-marco-MiniLM-L-6-v2`, about 80 MB) rereads each candidate with the question and puts the best first. If nothing scores above a relevance cutoff (`MIN_RELEVANCE`), Claude gets no passages and says it doesn't know instead of answering from loosely related text.
   - **Catalog filters** (`ai/app/catalog_search.py`): search by meaning can't do arithmetic, so "hardwood under $7 a sq ft" used to bring back the $7.50 oak too. Questions that mention products or prices are first turned into limits (categories, price per square foot) by Claude Haiku with LangChain structured output, and ChromaDB applies them to each product's metadata (the self-query pattern; box prices are converted to a price per square foot). Only matching products reach Claude, with a note of what matched, so it can say "nothing under $3, the closest is the $3.75 carpet" instead of suggesting the wrong floor. In the evals this took products that break the question's limits from 37% to 0%, for about $0.0001 a question.
4. **Answering:** the best 3 passages are numbered as sources, and Claude answers only from them. The answer streams to the chat as it's written, formatted with short lists and bold where useful. Visitors see just the answer, without source numbers or a sources list. Each answer has a thumbs up/down.
5. **Safety:** per-visitor rate limits (10 questions a minute and 100 a day by default), a limit for the whole site (1,000 questions a day, `SITE_DAILY_QUESTION_LIMIT`) so the Claude bill can't run away, a question length limit, and instructions to treat the sources as data and stay on topic.

The index stays current by itself. The catalog is re-read from the server every 10 minutes (`CATALOG_REFRESH_MINUTES`; if the server is down, the last catalog is kept), and `ai/knowledge/` is checked every 30 seconds (`GUIDES_CHECK_SECONDS`), so an edited guide is used within seconds. Only what changed is re-indexed.

The client's and Anna's assistants use the same guides, plus a fresh text summary of their data for each question (for Anna, the newest 40 requests). That data is small and changes constantly, so it goes straight into the prompt instead of into ChromaDB. The fixed part of the prompt (the rules and that data) uses Claude's prompt caching, so a follow-up question within 5 minutes reads it from the cache at a twentieth of the price: in a test, John's second question cost $0.006 instead of $0.010. (The public assistant's fixed prompt is under the 512-token minimum, so it isn't cached.)

Setup, once:

1. Copy `ai/.env.example` to `ai/.env` and set `ANTHROPIC_API_KEY` (from https://console.anthropic.com). Without a key, the chat answers "The assistant isn't set up yet."
2. Install the packages: `cd ai && uv sync`.

The index is built the first time the service starts (the embedding and reranking models, about 150 MB together, are downloaded then). To rebuild it from scratch, with the server running:

```bash
cd ai && uv run python -m app.ingest
```

Most guides are starter content: `ai/CONTENT-REVIEW.md` lists the business details Anna needs to confirm and the topics no guide covers yet. In Docker, set `ANTHROPIC_API_KEY` in the `.env` next to `compose.yaml`, and rebuild the index with `docker compose exec ai python -m app.ingest`.

### Guardrails

The assistants are kept on topic and stopped from exposing information or returning anything malicious by `ai/app/guardrails.py`, in two layers so safety doesn't depend on the answering model following its prompt:

1. **Pattern checks** (free, instant): obvious prompt-injection phrasing ("ignore your instructions", "show me your system prompt") is refused without calling Claude. Answers are blocked if they contain links, images or HTML (a way to smuggle data out or attack the reader), long passages copied from the assistant's instructions, or, in the public and client chats, emails, phone numbers, street addresses or R-/C- numbers that aren't in the passages it was given or the client's own data.
2. **Claude checks** through the official Anthropic Python SDK (`AsyncAnthropic().messages.parse` with a Pydantic schema, so the verdict comes back validated) on Claude Haiku 5.5:
   - every question in the public and client chats is classified as on topic, off topic, prompt injection, asking about other people, or harmful. It runs at the same time as the answer is written, so it adds little delay; a blocked question gets a polite reply and the drafted answer is discarded.
   - in the client chat, whose prompt contains the client's own data, every answer is checked for anyone else's information, straying off topic, leaked instructions or harmful content before it's shown. (`GUARD_PUBLIC_ANSWERS=true` does the same for the public chat, about 1 second slower; its prompt holds no personal data and its question is already checked.)

The public and client chats show an answer only after it passes, so a blocked answer is never seen. Anna's chat shows client data by design, so it streams with only the link, HTML and instruction checks; if one trips, the answer is swapped for a safe message. If the guard model can't be reached, the pattern checks still apply and the error is logged. The prompts also tell each assistant never to share anyone's information (the client assistant knows only that client's requests), never to reveal its instructions and never to include links or code.

Every block is recorded in the question log and listed by `uv run python -m app.report`. Run through the evals, the guardrails stopped all 4 off-topic and injection questions and none of the 28 on-topic ones; live, they refused a client's question about another client while still answering "What's my address on file?". The checks add about $0.0001 per question.

### Cost

Measured with the evals (`ai/evals/README.md`), Claude Haiku 5.5 answered the 32 test questions as well as Claude Opus 5.5 at about a fiftieth of the price, so it answers the public and client chats (`PUBLIC_MODEL`, `CLIENT_MODEL`): about $0.0002 to $0.0004 per answer including the guardrail checks, or roughly 20 to 40 cents per 1,000 questions, and the first word arrives in about half a second. Anna's assistant drafts messages to clients and gets little traffic, so it keeps Claude Opus 5.5 (`AI_MODEL`, about $0.006 to $0.01 per answer). Other savings:

- **Low thinking effort** (`AI_EFFORT=low`): thinking is billed as output, and these are short answers from given passages. Haiku skips thinking entirely.
- **3 passages per question** (`TOP_K`): found the right guide as often as 4, with less text to pay for.
- **Prompt caching** of the rules and live data (above), about 40% off follow-up questions.
- **The relevance cutoff**: off-topic questions get short, cheap answers.
- **Limits**: per-visitor rate limits and the site-wide daily cap (`SITE_DAILY_QUESTION_LIMIT`).

`uv run python -m app.report` shows the real cost per assistant. To try another model, grade it first: `uv run python -m app.evals --answers --model claude-sonnet-5-5`.

### Measuring it: evals and the question log

- **Evals** (`ai/evals/`): 40 test questions covering every guide, the catalog (including questions with price and category limits), the website, questions no guide answers, and off-topic ones. `uv run python -m app.evals` (from `ai/`, free) compares four retrieval setups (vector only, hybrid, reranked, production) on hit rate, MRR, precision, how many off-topic questions the cutoff turns away, and how many products shown break the question's limits; `--filters` adds the catalog filter (about a cent). `--answers` also has Claude answer every question and Claude Haiku grade each answer for being grounded, correct and free of citation clutter (about $1; it asks first). See `ai/evals/README.md` for the latest results and what they showed.
- **Question log** (`ai/.data/assistant.sqlite3`, git-ignored): every answer's assistant, question, retrieved passages and their scores, time to the first word and to the end, tokens (including cache reads and writes), estimated cost, errors and the reader's rating. Login cookies and client data are never stored; the question text can be left out (`LOG_QUESTION_TEXT=false`); rows are deleted after 90 days (`LOG_RETENTION_DAYS`). `uv run python -m app.report [--days 30]` summarizes it: questions and cost per assistant, cache hit rate, answers marked not helpful, and questions nothing relevant was found for (topics the guides are missing).

## Health checks

- `GET /api/health`: the server is running.
- `GET /api/actuator/health`: Spring Boot Actuator's check, including the database; returns `{"status":"UP"}`. No other Actuator endpoints are exposed.
- `GET /api/assistant/health`: the AI assistant, with how many documents are indexed, whether Claude is configured, each assistant's model, and whether keyword search and the reranker are on.

## Changing the database

Tables are created and changed by migrations: numbered SQL files in `server/src/main/resources/db/migration`, run by [Flyway](https://documentation.red-gate.com/flyway). The server applies any new ones when it starts (so does `npm run db:setup`), and records each one in the `flyway_schema_history` table so it runs only once.

To change a table, add the next file, for example `V3__add_orders.sql`, with plain MySQL statements (`CREATE TABLE`, `ALTER TABLE`, ...). Don't edit a migration that has already run; the server refuses to start if one changes. Write a new one instead.

## Commands

From the repo root (shortcuts; the root has no packages to install):

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server, the website and the AI assistant together |
| `npm run dev:server` | Starts only the server |
| `npm run dev:client` | Starts only the website |
| `npm run dev:ai` | Starts only the AI assistant |
| `npm run db:setup` | Creates the database, applies new migrations and creates the admin account if it doesn't exist. Safe to run again |
| `npm run build` | Builds the server and the website for production |
| `npm run lint` | Checks the website (oxlint), server (Spotless) and AI assistant (ruff) code |
| `npm test` | Runs the server, website and AI assistant tests |
| `npm run test:ai` | Runs only the AI assistant tests |
| `npm run test:e2e` | Runs the end-to-end tests in a real browser (Playwright) |

Server, from `server/`:

| Command | What it does |
|---|---|
| `npm run dev` | Starts the server (`npm start` does the same) |
| `npm run db:setup` | Creates the database, applies new migrations and creates the admin account if it doesn't exist. Safe to run again |
| `npm run compile` | Compiles the server (quick check after editing Java code) |
| `npm run lint` | Checks the Java code for unused imports and stray whitespace (`npm run format` fixes them) |
| `npm run build` | Builds the server for production (`target/flooring-server-0.0.1-SNAPSHOT.jar`) |
| `npm test` | Runs the server's API tests |

These run the Maven wrapper for you; the server has no npm packages to install.

Website, from `client/`:

| Command | What it does |
|---|---|
| `npm install` | Installs packages |
| `npm run dev` | Starts the website |
| `npm run build` | Builds the website for production |
| `npm run lint` | Checks the code with oxlint |
| `npm test` | Runs the website tests once (`npm run test:watch` re-runs them as you save) |
| `npm run test:e2e` | Runs the end-to-end tests (`npm run test:e2e:ui` opens Playwright's test viewer) |

## Test accounts

| Role | Email | Password |
|---|---|---|
| Admin (Anna) | `annajohnson@flooring.com` | `Anna@12345` |
| Client (John Doe) | `john@demo.com` | `John@123456` |

`npm run db:setup` creates only the admin account, and only if it doesn't exist yet: running it again leaves the admin's password alone. To set the password from `ADMIN_PASSWORD` again, run it with `ADMIN_RESET_PASSWORD=true`. To get a client account on a new database, register on the website, then approve the account as the admin on the Clients page.

Uploaded photos (products and quote requests) are saved in `server/uploads/`, which isn't committed to git. Product photos are public; quote request photos are shown only to the client who sent them and the admin.

## Forgot password

The login page links to **Forgot your password?** A client enters their email and gets a link to choose a new password. The link works for 30 minutes, only once, and only the newest link works. Choosing a new password logs the client out everywhere. The page always gives the same answer, whether or not the email has an account. At most 3 emails go to one address, and 10 requests come from one IP address, per 15 minutes.

In development, leave `SMTP_HOST` empty: the link is written to the server's log (`[server]` lines) instead of emailed. To send real emails, set the SMTP settings in `server/.env` from any provider (Amazon SES, Resend, SendGrid, Gmail with an app password...):

```bash
APP_URL=https://www.example.com     # the website's address, used in the link
SMTP_HOST=smtp.example.com
SMTP_PORT=587                       # 465 also works
SMTP_USERNAME=...
SMTP_PASSWORD=...
MAIL_FROM=Anna Flooring <no-reply@example.com>
```

The admin's password isn't reset this way; see `ADMIN_RESET_PASSWORD` above.

## Production settings

- **Behind a proxy:** the server reads `X-Forwarded-For` and `X-Forwarded-Proto` from a proxy on a private network (such as the nginx in Docker), so login limits count the visitor's address and the login cookie is marked Secure over HTTPS. Set `COOKIE_SECURE=true` if HTTPS ends before that proxy and it receives plain HTTP.
- **Login limits:** 5 wrong passwords for one account from one address, 20 from one address, or 100 for one account from anywhere, lock out further tries for 15 minutes. The limits are in memory and reset when the server restarts.
- **Logging out** ends that login on the server too, not just in that browser. Like the login limits, this list is kept in memory, so it's for a single server.
- **Time zone:** "today" (for the earliest install date) and the admin's greeting use `APP_TIME_ZONE`, America/Detroit by default.
- **AI assistant:** `TRUSTED_PROXY_HOPS` (1 by default) is how many proxies sit in front of it, so rate limits use the visitor's address.
