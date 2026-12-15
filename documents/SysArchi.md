2. System Architecture (Under the Hood)
2.1 High-Level Component Architecture
Text
+-------------------------------------------------------------------+
|                        FRONTEND (React + Vite)                    |
|  - Auth Context & RBAC Guard    - Inventory & Sales Tables        |
|  - SheetJS (xlsx) Parse/Export  - Recharts Dynamic Dashboard      |
|  - AI Command Bar               - Agent API & Sandbox Tester      |
+---------------------------------+---------------------------------+
                                  | HTTPS / REST (JSON + JWT)
                                  v
+-------------------------------------------------------------------+
|                     BACKEND (Node.js + Express)                   |
|                                                                   |
|  +-----------------------+    +--------------------------------+  |
|  | Human Auth Middleware |    | Agent Auth Middleware          |  |
|  | (JWT + Human RBAC)    |    | (API Key / Agent JWT + Scope)  |  |
|  +-----------+-----------+    +---------------+----------------+  |
|              |                                |                   |
|              v                                v                   |
|  +-----------------------+    +--------------------------------+  |
|  | Admin & AI Controller |    | Agent Serving Controller       |  |
|  | - Products / Sales    |    | - /api/agent/login             |  |
|  | - Bulk Upsert         |    | - /api/agent/catalog           |  |
|  | - Gemini Orchestrator |    | - /api/agent/inventory         |  |
|  +-----------+-----------+    | - /api/agent/inventory/update  |  |
|              |                | - /api/agent/sales             |  |
|              |                +---------------+----------------+  |
|              +----------------+---------------+                   |
|                               v                                   |
|  +-------------------------------------------------------------+  |
|  |         Data Access Layer (Prisma ORM / SQLite or PG)       |  |
|  +-------------------------------------------------------------+  |
+-------------------------------------------------------------------+
         ^                                         ^
         | @google/genai                           | HTTP + Agent Key
         v                                         |
+--------------------+                 +----------------------------+
| Google Gemini API  |                 | Standalone MCP Server      |
| (Tools + JSON Out) |                 | mcp-server/index.js        |
+--------------------+                 | (@modelcontextprotocol/sdk)|
                                       +----------------------------+
                                                   ^
                                                   | stdio / MCP
                                                   v
                                       +----------------------------+
                                       | External AI Host           |
                                       | (Claude Desktop / Cursor)  |
                                       +----------------------------+
2.2 Core Data Schema
User: id, email, passwordHash, name, role (ADMIN | MANAGER | ANALYST), createdAt
Product: id, sku (unique, e.g., NK-001), name, category (Footwear | Apparel | Accessories), price, stock, lowStockThreshold, status (ACTIVE | DRAFT | OUT_OF_STOCK), updatedAt
Sale: id, orderCode, productId (FK), quantity, totalAmount, channel (D2C_WEB | NIKE_APP | WHOLESALE), soldAt
AgentKey: id, name, keyPrefix, keyHash (or plaintext/masked demo keys for sandbox visibility), role (agent_readonly | agent_manager), isActive, lastUsedAt
AuditLog (recommended): id, actorType (HUMAN | AGENT | AI_PROMPT), actorIdentifier, action, targetSku, status (SUCCESS | DENIED), createdAt
2.3 Folder Structure
Text
nike-agentic-admin/
├── frontend/                  # Vite + React + Tailwind + Recharts + SheetJS
│   ├── src/
│   │   ├── components/        # CommandBar, DynamicDashboard, Modals, Tables
│   │   ├── pages/             # Login, Inventory, Sales, AgentSandbox
│   │   ├── context/           # AuthContext, ToastContext
│   │   └── utils/             # rbac.ts, excel.ts
├── backend/                   # Express + Prisma + Gemini Orchestrator
│   ├── prisma/                # schema.prisma & seed.js
│   └── src/
│       ├── middleware/        # verifyHumanJwt, requireRole, verifyAgentAuth
│       ├── routes/            # auth, products, sales, ai, agent
│       └── services/          # geminiService.js, inventoryService.js
├── mcp-server/                # Standalone MCP Server
│   ├── index.js               # @modelcontextprotocol/sdk implementation
│   └── mcp.json               # Sample Claude/Cursor client config
└── sample-data/
    └── nike_inventory.csv     # Ready-to-upload test spreadsheet
3. Site Workflows (Under the Hood)
Workflow A: Human Login & Dual-Layer RBAC
User clicks a quick-fill button (e.g., analyst@nike-admin.com) and submits /api/auth/login.
Backend verifies credentials and signs a JWT containing { userId, email, role }.
Frontend stores the JWT and user profile:
UI components query can(user.role, 'DELETE_PRODUCT') to hide or disable buttons (e.g., Delete button hidden for Manager/Analyst; Upload CSV disabled for Analyst).
On any API request, verifyHumanJwt decodes the token and requireRole([...]) checks permissions before any controller logic runs. Even if someone bypasses the UI via curl, the server returns 403 Forbidden.
Workflow B: Bulk CSV / Excel Upload & Download
Upload: User drops nike_inventory.csv or .xlsx into the modal.
Frontend uses SheetJS (XLSX.read) to parse sheets into JSON rows and displays a validation preview (missing SKUs, negative stock, invalid prices) before sending.
User confirms -> POST /api/products/bulk (Admin & Manager only) -> Backend wraps upserts in a DB transaction (sku as key) and returns { created, updated, errors }.
Download: User clicks Export (or triggers via AI prompt).
Frontend fetches filtered data (or uses current dataset) and generates .csv or .xlsx via XLSX.utils.json_to_sheet + XLSX.writeFile.
Workflow C: AI Command Bar (Prompt -> Action / Dashboard / File)
This is the core agentic workflow inside the admin panel:
User enters a prompt (e.g., "Add 40 units to Air Force 1" or "Generate a dashboard showing revenue by category and top 5 low-stock products").
Frontend sends POST /api/ai/command with { prompt } and the user's JWT.
Backend's geminiService fetches lightweight live context (e.g., current SKU/name list and category summaries so Gemini matches "Air Force 1" accurately to NK-001) and calls @google/genai with Function Declarations:
update_product_stock({ sku, deltaOrAbsolute, mode })
create_product({ sku, name, category, price, stock })
delete_product({ sku })
trigger_export({ dataset: "inventory" | "sales", filter: "all" | "low_stock", format: "csv" | "xlsx" })
open_upload_modal({})
render_dashboard({ title, kpis: [...], charts: [...] })
RBAC Gate (Crucial): When Gemini selects a tool call (e.g., delete_product), the backend checks the caller's JWT role against that tool's required permission before executing the DB query.
If an Analyst prompts "Delete SKU NK-019", the backend blocks execution and returns { status: "FORBIDDEN", message: "Role ANALYST is not permitted to execute delete_product" }.
Execution & Response:
For DB mutations -> executes Prisma transaction, returns structured action summary; frontend refreshes table + shows toast.
For file/UI triggers -> returns { action: "EXPORT_FILE", payload: ... } or { action: "OPEN_UPLOAD_MODAL" }, which the frontend executes immediately.
For dashboards -> backend queries real aggregated metrics (or runs Gemini's requested query plan) and returns the structured JSON config; frontend swaps/opens the Dynamic AI Dashboard view with Recharts visualizations.
Workflow D: Agent API & Sandbox + MCP Server
Agent Sandbox UI:
Displays the two seeded agent keys (agent_readonly and agent_manager) and an interactive /api/agent/login tester (exchanging an API key for a short-lived Agent Bearer Token, or passing x-api-key directly).
Users can click any endpoint card (GET /catalog, GET /inventory, POST /inventory/update, GET /sales) to inspect live payloads, latency, and HTTP status codes.
Clicking "Test RBAC Block" pre-loads the agent_readonly credential against POST /api/agent/inventory/update, visibly returning 403 Forbidden: Insufficient agent scope (requires agent_manager).
MCP Server (mcp-server/index.js):
Runs as a standalone Node process reading NIKE_ADMIN_URL and NIKE_AGENT_API_KEY from env/config (mcp.json).
Registers 4 MCP tools (get_catalog, get_inventory, update_stock, get_sales_report) with Zod input schemas[4].
Each tool makes an authenticated HTTP request to /api/agent/* and returns structured JSON back to the MCP host. Note that RBAC applies identically here—if configured with the agent_readonly key, calling update_stock via MCP returns a clean tool error from the backend's 403 response.











3. Site Workflows (Under the Hood)
Workflow A: Human Login & Dual-Layer RBAC
User clicks a quick-fill button (e.g., analyst@nike-admin.com) and submits /api/auth/login.
Backend verifies credentials and signs a JWT containing { userId, email, role }.
Frontend stores the JWT and user profile:
UI components query can(user.role, 'DELETE_PRODUCT') to hide or disable buttons (e.g., Delete button hidden for Manager/Analyst; Upload CSV disabled for Analyst).
On any API request, verifyHumanJwt decodes the token and requireRole([...]) checks permissions before any controller logic runs. Even if someone bypasses the UI via curl, the server returns 403 Forbidden.
Workflow B: Bulk CSV / Excel Upload & Download
Upload: User drops nike_inventory.csv or .xlsx into the modal.
Frontend uses SheetJS (XLSX.read) to parse sheets into JSON rows and displays a validation preview (missing SKUs, negative stock, invalid prices) before sending.
User confirms -> POST /api/products/bulk (Admin & Manager only) -> Backend wraps upserts in a DB transaction (sku as key) and returns { created, updated, errors }.
Download: User clicks Export (or triggers via AI prompt).
Frontend fetches filtered data (or uses current dataset) and generates .csv or .xlsx via XLSX.utils.json_to_sheet + XLSX.writeFile.
Workflow C: AI Command Bar (Prompt -> Action / Dashboard / File)
This is the core agentic workflow inside the admin panel:
User enters a prompt (e.g., "Add 40 units to Air Force 1" or "Generate a dashboard showing revenue by category and top 5 low-stock products").
Frontend sends POST /api/ai/command with { prompt } and the user's JWT.
Backend's geminiService fetches lightweight live context (e.g., current SKU/name list and category summaries so Gemini matches "Air Force 1" accurately to NK-001) and calls @google/genai with Function Declarations:
update_product_stock({ sku, deltaOrAbsolute, mode })
create_product({ sku, name, category, price, stock })
delete_product({ sku })
trigger_export({ dataset: "inventory" | "sales", filter: "all" | "low_stock", format: "csv" | "xlsx" })
open_upload_modal({})
render_dashboard({ title, kpis: [...], charts: [...] })
RBAC Gate (Crucial): When Gemini selects a tool call (e.g., delete_product), the backend checks the caller's JWT role against that tool's required permission before executing the DB query.
If an Analyst prompts "Delete SKU NK-019", the backend blocks execution and returns { status: "FORBIDDEN", message: "Role ANALYST is not permitted to execute delete_product" }.
Execution & Response:
For DB mutations -> executes Prisma transaction, returns structured action summary; frontend refreshes table + shows toast.
For file/UI triggers -> returns { action: "EXPORT_FILE", payload: ... } or { action: "OPEN_UPLOAD_MODAL" }, which the frontend executes immediately.
For dashboards -> backend queries real aggregated metrics (or runs Gemini's requested query plan) and returns the structured JSON config; frontend swaps/opens the Dynamic AI Dashboard view with Recharts visualizations.
Workflow D: Agent API & Sandbox + MCP Server
Agent Sandbox UI:
Displays the two seeded agent keys (agent_readonly and agent_manager) and an interactive /api/agent/login tester (exchanging an API key for a short-lived Agent Bearer Token, or passing x-api-key directly).
Users can click any endpoint card (GET /catalog, GET /inventory, POST /inventory/update, GET /sales) to inspect live payloads, latency, and HTTP status codes.
Clicking "Test RBAC Block" pre-loads the agent_readonly credential against POST /api/agent/inventory/update, visibly returning 403 Forbidden: Insufficient agent scope (requires agent_manager).
MCP Server (mcp-server/index.js):
Runs as a standalone Node process reading NIKE_ADMIN_URL and NIKE_AGENT_API_KEY from env/config (mcp.json).
Registers 4 MCP tools (get_catalog, get_inventory, update_stock, get_sales_report) with Zod input schemas[4].
Each tool makes an authenticated HTTP request to /api/agent/* and returns structured JSON back to the MCP host. Note that RBAC applies identically here—if configured with the agent_readonly key, calling update_stock via MCP returns a clean tool error from the backend's 403 response.
4. Choices & Decisions Needed Before Implementation
Please review these 6 decision points and let me know your choices (e.g., "1A, 2B, 3A..."):
1. Database & ORM Setup
Option A: SQLite + Prisma (Zero-config local) — Runs immediately out-of-the-box with npx prisma db push && npm run seed. Best for instant local evaluation with zero external dependencies.
Option B: PostgreSQL (Neon / Docker) + Prisma — Closer to cloud production, requires a DATABASE_URL connection string before running.
2. AI Prompt Mutation Safety (Prompt CRUD)
Option A: Execute Immediately (with Undo/Toast) —Typing "Add 40 units to Air Force 1" updates the DB right away if RBAC passes (fastest UX for demos).
Option B: Human-in-the-Loop Confirmation for Destructive/Write Actions — Read/Dashboards/Exports execute immediately, while Create/Update/Delete return a parsed Action Preview Card ("Confirm: Delete SKU NK-019 (Nike Pegasus 41)?") before committing.
3. Dynamic AI Dashboard Data Grounding
Option A: Pre-computed Analytics + Gemini Layout Selector — Backend queries accurate SQL/Prisma aggregations (revenue by category, low-stock items, sales trend) and passes them to Gemini to select/format KPIs, chart types, and narrative insights. (Zero math hallucinations, 100% accurate numbers).
Option B: Gemini Tool-Loop (query_analytics tools) — Gemini requests specific metric tools in turn 1, backend runs the queries, and Gemini returns the Recharts config in turn 2. (More flexible for arbitrary prompts, slightly higher latency).
4. Agent Authentication Model
Option A: Dual Support (Direct x-api-key Header + POST /api/agent/login JWT Exchange) — Supports both simple API key calls (great for MCP scripts) and an explicit /api/agent/login endpoint that issues a scoped Agent Bearer JWT (satisfies both requirements seamlessly).
Option B: Strict Token Exchange Only — Agents must call /api/agent/login with their API key first to get a Bearer JWT before calling catalog/inventory/sales endpoints.
5. Bulk CSV/Excel Import Conflict Strategy
Option A: Smart Upsert (sku match) — Existing SKUs get updated (stock/price/status), new SKUs get inserted.
Option B: User-Selectable Mode in Modal — Toggle between "Replace Stock Values" vs "Add to Existing Stock" when uploading.
6. UI Theme & MCP SDK Version
Theme: Light/Dark toggle (defaulting to Dark SaaS aesthetic with Nike monochrome + volt/orange accents) OR Clean Light Minimalist default?
MCP SDK: Pin @modelcontextprotocol/sdk v1.x (as named in your spec, widely compatible with current mcp.json setups)[3][4] vs v2 @modelcontextprotocol/server[5]?