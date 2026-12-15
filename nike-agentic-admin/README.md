# Nike Agentic Admin & Inventory Management System

Internal operations platform for Nike D2C operations featuring dual-layer RBAC, SheetJS CSV/XLSX bulk I/O, Gemini-powered AI Command Bar with human-in-the-loop mutation confirmation, Dynamic Recharts Dashboard, Strict Agent Token Exchange API + Sandbox, and standalone MCP v2 Server.

## Architecture Decisions
- **Database & ORM**: PostgreSQL + Prisma ORM (`docker-compose.yml` included for local Postgres, compatible with Neon)
- **AI Mutation Safety**: Human-in-the-loop confirmation cards for Create/Update/Delete; Reads, Exports, and Dashboards execute immediately
- **Dynamic AI Dashboard**: Pre-computed Prisma/SQL analytics grounded into Gemini layout selector (zero math hallucinations)
- **Agent Authentication**: Strict Token Exchange (`POST /api/agent/login` -> short-lived Agent Bearer JWT)
- **Bulk Import Conflict Strategy**: Smart Upsert on `sku`
- **UI Theme & MCP**: Clean Light Minimalist default theme; `@modelcontextprotocol/server` v2.x

## Quick Start

### 1. Start PostgreSQL (Docker or Neon)
```bash
docker compose up -d
```
Or configure `DATABASE_URL` in `backend/.env` (see `backend/.env.example`).

### 2. Backend Setup
```bash
cd backend
cp .env.example .env
npm install
npx prisma db push
npm run seed
npm run dev
```

### 3. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```

### 4. MCP v2 Server
```bash
cd mcp-server
npm install
# Configure NIKE_ADMIN_URL and NIKE_AGENT_API_KEY (see mcp.json)
node index.js
```
