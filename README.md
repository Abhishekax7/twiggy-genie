# Twiggy Genie

An AI-powered food-ordering web application built with **FastAPI**, **Gemini tool calling**, **JWT authentication**, and a **React (Vite)** frontend. Genie enforces dietary, allergen, city, and budget guardrails end-to-end while supporting natural-language and Hinglish ordering.

## Live Deployments
* **Frontend:** https://twiggy-genie-frontend-oacs.onrender.com
* **Backend API:** https://twiggy-genie-1ped.onrender.com
* **API Docs (Swagger):** https://twiggy-genie-1ped.onrender.com/docs
* **MCP Endpoint:** https://twiggy-genie-1ped.onrender.com/mcp/
* **GitHub Repository:** https://github.com/Abhishekax7/twiggy-genie

## Key Features
* **AI Agent (`backend/app/agent.py`):** Multi-turn Gemini tool calling (`search_restaurants`, `get_menu`, `add_to_cart`, `update_cart_item`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) with loop-prevention rules and a cart-summary fallback reply.
* **Guardrails:** Enforces diet (e.g., vegetarian), allergen exclusions (e.g., no peanuts), city filtering (Bengaluru), and a **₹500** cart budget cap.
* **Hinglish & Time-of-Day Context:** Understands and responds in Hinglish and injects deterministic IST time-of-day meal suggestions into the agent prompt.
* **Auth & Evaluation:** JWT-protected endpoints with a dedicated `/api/eval/token` route for automated testing.

## M6 Evaluation Results
Evaluated via `backend/eval.py` (results saved in `backend/eval_results.json`):

| Metric | Result |
| :--- | :--- |
| Intents Passed | **25 / 25** (100%) |
| Guardrail Violations | **0** |

## Local Setup

### Backend
```bash
cd backend
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

## Quick API Test (Render)
```bash
TOKEN=$(curl -s -X POST "https://twiggy-genie-1ped.onrender.com/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}' \
  | python3 -c "import sys, json; print(json.load(sys.stdin)['token'])")

curl -X POST "https://twiggy-genie-1ped.onrender.com/api/chat" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"message": "kuch spicy aur veg dikhao under 300, no peanuts", "history": []}'
```
