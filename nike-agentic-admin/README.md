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

### 4. MCP v2 Server (Remote HTTP `/mcp` on Render or Local `--stdio`)
```bash
cd mcp-server
npm install
# Configure NIKE_ADMIN_URL and NIKE_AGENT_API_KEY (see mcp.json)
# Local stdio mode (Claude Desktop / Cursor):
node index.js --stdio
# Remote HTTP mode (Render Web Service, exposes /health and /mcp):
node index.js
```

## Cloud Deployment (Render Backend + Vercel Frontend + Neon DB)

### Backend on Render (`nike-agentic-admin/backend`)
- Included blueprint: [`../render.yaml`](../render.yaml)
- **Root Directory:** `nike-agentic-admin/backend`
- **Build Command:** `npm install && npx prisma generate && npx prisma db push`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`
- **Environment Variables:**
  - `DATABASE_URL` (Neon Postgres connection string with `?sslmode=require&connect_timeout=15&pool_timeout=15`)
  - `JWT_SECRET`
  - `AGENT_JWT_SECRET`
  - `GEMINI_API_KEY`
  - `GEMINI_MODEL=gemini-3.5-flash-lite`
  - `CORS_ORIGIN=https://<your-vercel-domain>.vercel.app`

### Frontend on Vercel (`nike-agentic-admin/frontend`)
- **Root Directory:** `nike-agentic-admin/frontend`
- **Framework Preset:** `Vite` (configured via `frontend/vercel.json`)
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variables:**
  - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`

