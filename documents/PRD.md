1. Product Requirements Document (PRD)
1.1 Overview
An Agentic E-Commerce Admin & Inventory Management System tailored for a D2C brand (Nike). It excludes any public customer storefront and focuses exclusively on internal operations: human administration with strict RBAC, bulk spreadsheet operations, a natural-language AI Command Bar powered by Gemini, an Agent-ready REST API with an interactive testing sandbox, and an MCP server boilerplate so external AI agents (Claude Desktop, Cursor, custom agents) can operate the store programmatically.
1.2 Personas & RBAC Permission Matrix
Role / Credential	View Inventory & Sales	Create / Update Stock	Delete Products	CSV/XLSX Upload	CSV/XLSX Download	AI Prompt: Read & Dashboards	AI Prompt: Write/Delete	Manage Agent Keys
Admin (admin@nike-admin.com)	Yes	Yes	Yes	Yes	Yes	Yes	Yes (Create/Update/Delete)	Yes
Inventory Manager (manager@nike-admin.com)	Yes	Yes	No (403)	Yes	Yes	Yes	Yes (Create/Update only)	No (403)
Analyst (analyst@nike-admin.com)	Yes	No (403)	No (403)	No (403)	Yes	Yes	No (403)	No (403)
Agent: Manager (agent_manager)	Yes	Yes (Stock)	No	N/A	N/A	N/A	N/A	N/A
Agent: Read-Only (agent_readonly)	Yes	No (403)	No	N/A	N/A	N/A	N/A	N/A
1.3 Functional Requirements
Authentication & RBAC Enforcement
Login view with 1-click demo credential buttons for Admin, Manager, and Analyst.
Dual-layer RBAC: UI hides/disables unauthorized controls; Express middleware validates token + role and returns 403 Forbidden on unauthorized attempts.
Inventory & Sales Management + Spreadsheet I/O
Searchable, filterable (by category, status, low-stock threshold) Inventory & Sales tables.
Low-stock warning badges (e.g., stock <= reorderThreshold).
Standard modals for Create, Edit, and Delete product records.
Drag-and-drop .csv / .xlsx import (parsed via SheetJS xlsx) for bulk upsert, plus 1-click export of Inventory or Sales to .csv or .xlsx.
Seed script generating 20 realistic Nike products (NK-001 to NK-020 across Footwear, Apparel, Accessories) and 30 sample sales records, plus sample-data/nike_inventory.csv.
Prompt-Ready Interface (AI Command Bar)
Persistent natural-language command bar powered by @google/genai (Gemini Function Calling + Structured JSON Output)[1][2].
Prompt CRUD: Translate commands (e.g., "Add 40 units to Air Force 1", "Delete SKU NK-019") into DB mutations only if the logged-in user's RBAC permits it; otherwise surface an RBAC rejection notice.
Prompt File Actions: Commands like "Export low stock items to CSV" trigger an immediate client download; "Upload inventory" opens the dropzone modal.
Prompt Dashboards: Commands like "Generate a dashboard showing revenue by category and top 5 low-stock products" return a structured JSON config rendered dynamically with KPI cards and Recharts (BarChart, PieChart, LineChart).
Agent API & Interactive Sandbox
Dedicated Agent API & Sandbox view displaying seeded agent credentials, /api/agent/login, and live curl/JSON testers for:
GET /api/agent/catalog
GET /api/agent/inventory
POST /api/agent/inventory/update
GET /api/agent/sales
Dedicated "Test RBAC Block" button that fires POST /api/agent/inventory/update using the agent_readonly credential to demonstrate an immediate 403 Forbidden JSON error.
MCP Server Boilerplate
Standalone mcp-server/index.js using @modelcontextprotocol/sdk[3], authenticating via Agent API Key against the Express backend and exposing get_catalog, get_inventory, update_stock, and get_sales_report, accompanied by mcp.json.