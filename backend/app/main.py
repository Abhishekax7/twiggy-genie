import uuid
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db, Base, engine, SessionLocal
from app.models import User, Order
from app.auth import (
    CITY_COORDS,
    hash_password,
    verify_password,
    create_access_token,
    get_user_from_token,
    get_current_user,
    create_eval_user,
)
from app import services
from app.mcp_server import mcp, current_mcp_user_id

mcp_asgi_app = mcp.streamable_http_app()

@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    async with mcp.session_manager.run():
        yield

app = FastAPI(title="Twiggy Genie API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ASGI wrapper to enforce Bearer authentication on every /mcp request
class MCPAuthMiddleware:
    def __init__(self, asgi_app):
        self.asgi_app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.asgi_app(scope, receive, send)

        headers = dict(scope.get("headers") or [])
        auth_header = headers.get(b"authorization", b"").decode("latin1")
        if not auth_header.lower().startswith("bearer "):
            resp = JSONResponse({"error": "Missing Authorization Bearer token"}, status_code=401)
            return await resp(scope, receive, send)

        token = auth_header.split(" ", 1)[1].strip()
        db = SessionLocal()
        try:
            user = get_user_from_token(token, db)
            if not user:
                resp = JSONResponse({"error": "Invalid or expired Bearer token"}, status_code=401)
                return await resp(scope, receive, send)
            ctx_token = current_mcp_user_id.set(user.id)
        finally:
            db.close()

        try:
            await self.asgi_app(scope, receive, send)
        finally:
            current_mcp_user_id.reset(ctx_token)

app.mount("/mcp", MCPAuthMiddleware(mcp_asgi_app))

# --- Schemas ---
class EvalTokenRequest(BaseModel):
    diet: str = "veg"
    allergens: list[str] = Field(default_factory=list)
    city: str = "Bengaluru"
    budget: float = 500.0

class SignupRequest(BaseModel):
    email: str
    password: str
    name: str = "Twiggy User"
    city: str = "Bengaluru"
    address: str = "City Center"
    diet: str = "veg"
    allergens: list[str] = Field(default_factory=list)
    default_budget: float = 500.0

class LoginRequest(BaseModel):
    email: str
    password: str

class ProfileUpdateRequest(BaseModel):
    name: str | None = None
    city: str | None = None
    address: str | None = None
    diet: str | None = None
    allergens: list[str] | None = None
    default_budget: float | None = None

class CartAddRequest(BaseModel):
    dish_id: str
    quantity: int = 1

class CartUpdateRequest(BaseModel):
    quantity: int

class PlaceOrderRequest(BaseModel):
    confirmation_id: str
    high_value_confirmed: bool = False

# --- Health ---
@app.get("/")
def root():
    return {"service": "Twiggy Genie API", "status": "ok", "mcp_endpoint": "/mcp"}

@app.get("/health")
def health():
    return {"status": "ok"}

# --- Required Eval Contract ---
@app.post("/api/eval/token")
def issue_eval_token(body: EvalTokenRequest, db: Session = Depends(get_db)):
    user, token = create_eval_user(
        db=db,
        diet=body.diet,
        allergens=body.allergens,
        city=body.city,
        budget=body.budget,
    )
    return {
        "token": token,
        "user": {
            "id": user.id,
            "diet": user.diet,
            "allergens": user.allergens,
            "city": user.city,
            "budget": user.default_budget,
        },
    }

# --- Auth & Profile ---
@app.post("/api/auth/signup")
def signup(body: SignupRequest, db: Session = Depends(get_db)):
    if db.query(User).filter(User.email == body.email.lower().strip()).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    lat, lng = CITY_COORDS.get(body.city, CITY_COORDS["Bengaluru"])
    user = User(
        id=f"usr_{uuid.uuid4().hex[:12]}",
        email=body.email.lower().strip(),
        password_hash=hash_password(body.password),
        name=body.name.strip(),
        city=body.city,
        address=body.address,
        lat=lat,
        lng=lng,
        diet=body.diet.lower().strip(),
        allergens=[a.lower().strip() for a in body.allergens if a.strip()],
        default_budget=body.default_budget,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return {
        "token": create_access_token(user.id),
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "city": user.city,
            "address": user.address,
            "diet": user.diet,
            "allergens": user.allergens,
            "default_budget": user.default_budget,
        },
    }

@app.post("/api/auth/login")
def login(body: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == body.email.lower().strip()).first()
    if not user or not user.password_hash or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return {
        "token": create_access_token(user.id),
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "city": user.city,
            "address": user.address,
            "diet": user.diet,
            "allergens": user.allergens,
            "default_budget": user.default_budget,
        },
    }

@app.get("/api/profile")
def get_profile(user: User = Depends(get_current_user)):
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "city": user.city,
        "address": user.address,
        "diet": user.diet,
        "allergens": user.allergens,
        "default_budget": user.default_budget,
    }

@app.patch("/api/profile")
def update_profile(
    body: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if body.name is not None:
        user.name = body.name.strip()
    if body.city is not None:
        user.city = body.city
        user.lat, user.lng = CITY_COORDS.get(body.city, (user.lat, user.lng))
    if body.address is not None:
        user.address = body.address
    if body.diet is not None:
        user.diet = body.diet.lower().strip()
    if body.allergens is not None:
        user.allergens = [a.lower().strip() for a in body.allergens if a.strip()]
    if body.default_budget is not None:
        user.default_budget = body.default_budget
    db.commit()
    db.refresh(user)
    return get_profile(user)

# --- Commerce REST API ---
@app.get("/api/restaurants")
def api_search_restaurants(
    city: str | None = None,
    cuisine: str | None = None,
    min_rating: float | None = None,
    max_price_band: int | None = None,
    max_eta_minutes: int | None = None,
    open_only: bool = True,
    query: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return {
        "restaurants": services.search_restaurants(
            db, user, city, cuisine, min_rating, max_price_band, max_eta_minutes, open_only, query
        )
    }

@app.get("/api/restaurants/{restaurant_id}/menu")
def api_get_menu(
    restaurant_id: str,
    veg_only: bool | None = None,
    max_price: float | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    safe_for_user_only: bool = False,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return services.get_menu(
        db, user, restaurant_id, veg_only, max_price, min_spice, max_spice, safe_for_user_only
    )

@app.get("/api/cart")
def api_view_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return services.view_cart(db, user)

@app.post("/api/cart/items")
def api_add_to_cart(
    body: CartAddRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return services.add_to_cart(db, user, body.dish_id, body.quantity)

@app.patch("/api/cart/items/{dish_id}")
def api_update_cart_item(
    dish_id: str,
    body: CartUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return services.update_cart_item(db, user, dish_id, body.quantity)

@app.delete("/api/cart")
def api_clear_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return services.clear_cart(db, user)

@app.post("/api/orders/preview")
def api_preview_order(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return services.preview_order(db, user)

@app.post("/api/orders")
def api_place_order(
    body: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return services.place_order(db, user, body.confirmation_id, body.high_value_confirmed)

@app.get("/api/orders")
def api_list_orders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    orders = (
        db.query(Order)
        .filter(Order.user_id == user.id)
        .order_by(Order.created_at.desc())
        .all()
    )
    return {"orders": [services.track_order(db, user, o.id) for o in orders]}

@app.get("/api/orders/{order_id}")
def api_track_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return services.track_order(db, user, order_id)

@app.post("/api/orders/{order_id}/cancel")
def api_cancel_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return services.cancel_order(db, user, order_id)


class ChatMessage(BaseModel):
    message: str
    history: list[dict] = []


@app.post("/api/chat")
def api_chat(
    body: ChatMessage,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.agent import run_genie_turn
    return run_genie_turn(db=db, user=user, message=body.message, history=body.history)


# --- Phase 3: SSE Live Order Tracking & Group Orders ---
import asyncio as _asyncio
import json as _json
import uuid as _uuid
from fastapi.responses import StreamingResponse as _StreamingResponse

GROUP_ORDERS: dict[str, dict] = {}


class GroupItemBody(BaseModel):
    dish_name: str
    price: float
    quantity: int = 1
    added_by: str = "Friend"


@app.get("/api/orders/{order_id}/events")
async def api_order_events(
    order_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    async def event_stream():
        last_status = None
        for _ in range(12):
            data = services.track_order(db, user, order_id)
            status = (data.get("status") or "").lower()
            if status != last_status:
                last_status = status
                yield f"data: {_json.dumps(data)}\n\n"
            if status in ("delivered", "cancelled"):
                break
            await _asyncio.sleep(3)

    return _StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/group-orders")
def api_create_group_order(user: User = Depends(get_current_user)):
    gid = _uuid.uuid4().hex[:8]
    GROUP_ORDERS[gid] = {
        "group_id": gid,
        "host_id": user.id,
        "items": [],
        "subtotal": 0.0,
    }
    return GROUP_ORDERS[gid]


@app.get("/api/group-orders/{group_id}")
def api_get_group_order(group_id: str):
    group = GROUP_ORDERS.get(group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group order not found")
    return group


@app.post("/api/group-orders/{group_id}/items")
def api_add_group_item(group_id: str, body: GroupItemBody):
    group = GROUP_ORDERS.get(group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group order not found")
    qty = max(1, body.quantity)
    line_total = round(body.price * qty, 2)
    group["items"].append({
        "dish_name": body.dish_name,
        "price": body.price,
        "quantity": qty,
        "added_by": body.added_by or "Friend",
        "line_total": line_total,
    })
    group["subtotal"] = round(sum(i["line_total"] for i in group["items"]), 2)
    return group
