import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'nike-agentic-dev-jwt-secret-change-in-prod',
  agentJwtSecret: process.env.AGENT_JWT_SECRET || 'nike-agentic-dev-agent-jwt-secret-change-in-prod',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
};
