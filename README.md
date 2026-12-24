# Twiggy Genie

An AI-powered food-ordering web application built with **FastAPI**, **Gemini tool calling**, **MCP (Streamable HTTP)**, **JWT authentication**, and a **React (Vite)** frontend.

## Live Deployments
* **Frontend:** https://twiggy-genie-frontend-oacs.onrender.com
* **Backend API:** https://twiggy-genie-1ped.onrender.com
* **API Docs (Swagger):** https://twiggy-genie-1ped.onrender.com/docs
* **MCP Endpoint:** https://twiggy-genie-1ped.onrender.com/mcp/
* **GitHub Repository:** https://github.com/Abhishekax7/twiggy-genie

## Test Logins & Automated Eval Token
Use `POST /api/eval/token` to create a fresh test user and obtain a Bearer token (usable for both `/api/*` and `/mcp/`):
```bash
TOKEN=$(curl -s -X POST "https://twiggy-genie-1ped.onrender.com/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}' \
  | python3 -c "import sys, json; print(json.load(sys.stdin)['token'])")
```

## Feature Status
| Requirement | Status |
| :--- | :--- |
| M1 Auth & Profile (diet, allergens, budget, isolation) | Done |
| M2 Commerce API (filters, ETA, lifecycle simulator, closed rules) | Done |
| M3 MCP Server (`/mcp/` with Bearer auth + 9 tools) | Done |
| M4 Genie Agent (multi-turn, clarifying Qs, preview confirmation) | Done |
| M5 Code-level Guardrails (diet, allergens, budget, prompt injection) | Done |
| M6 Evals (`backend/eval.py` -> `backend/eval_results.json`) | Done (25/25 intents) |
| G1 Streaming-style replies & collapsible tool-call trace | Done |
| G2 Preference memory from past orders | Done |
| G3 Live order tracking via SSE (`GET /api/orders/{order_id}/events`) | Done |
| Bonus: Voice ordering (Web Speech API), Hinglish, Group orders (`?group=<id>`), Time-of-day & weather suggestions | Done |

## M6 Evaluation Results
Results saved in `backend/eval_results.json`:
* **Task success:** 25 / 25 intents passed (100%)
* **Constraint violations:** 0
* **Average tool calls / latency / cost:** Recorded per run in `backend/eval_results.json`

## Local Setup & Environment Variables
Copy `.env.example` (if present in `backend/`) to `backend/.env` and set `GEMINI_API_KEY`, `DATABASE_URL`, and `JWT_SECRET`.

```bash
# Backend
cd backend && uvicorn app.main:app --reload --port 8000

# Frontend
cd frontend && npm install && npm run dev
```

## AI Usage Log
* Used AI coding assistance (Gemini) for debugging the `/api/chat` loop fallback, adding Hinglish/IST/weather context, scaffolding `GenieChat.jsx` (voice input, streaming display, tool trace), `GroupOrder.jsx` (SSE + shared links), and drafting `README.md` and `ARCHITECTURE.md`. All code was verified and tested against the live Render deployment.
