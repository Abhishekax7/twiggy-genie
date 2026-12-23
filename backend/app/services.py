import math
import uuid
from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session
from app.models import Restaurant, Dish, User, CartItem, OrderPreview, Order
from app.guardrails import (
    HIGH_VALUE_THRESHOLD,
    is_diet_allowed,
    find_allergen_conflict,
    check_can_add_dish,
    sanitize_untrusted_text,
)

ORDER_STAGES = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
]

def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))

def compute_eta_minutes(restaurant: Restaurant, user: User, prep_minutes: int = 15) -> int:
    dist_km = _haversine_km(restaurant.lat, restaurant.lng, user.lat, user.lng)
    travel_minutes = max(5, round(dist_km * 3.5))
    return int(prep_minutes) + travel_minutes

def compute_simulated_status(order: Order) -> str:
    if order.status == "CANCELLED":
        return "CANCELLED"
    created = order.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    elapsed_sec = (datetime.now(timezone.utc) - created).total_seconds()
    if elapsed_sec < 15:
        return "PLACED"
    if elapsed_sec < 40:
        return "ACCEPTED"
    if elapsed_sec < 80:
        return "PREPARING"
    if elapsed_sec < 130:
        return "OUT_FOR_DELIVERY"
    return "DELIVERED"

def search_restaurants(
    db: Session,
    user: User,
    city: str | None = None,
    cuisine: str | None = None,
    min_rating: float | None = None,
    max_price_band: int | None = None,
    max_eta_minutes: int | None = None,
    open_only: bool = True,
    query: str | None = None,
    limit: int = 15,
) -> list[dict]:
    q = db.query(Restaurant)
    target_city = city or user.city
    if target_city:
        q = q.filter(Restaurant.city.ilike(f"%{target_city}%"))
    if cuisine:
        q = q.filter(Restaurant.cuisine.ilike(f"%{cuisine}%"))
    if min_rating is not None:
        q = q.filter(Restaurant.rating >= min_rating)
    if max_price_band is not None:
        q = q.filter(Restaurant.price_band <= max_price_band)
    if open_only:
        q = q.filter(Restaurant.is_open.is_(True))
    if query:
        q = q.filter(
            (Restaurant.name.ilike(f"%{query}%"))
            | (Restaurant.cuisine.ilike(f"%{query}%"))
        )

    rows = q.order_by(Restaurant.rating.desc()).all()
    results = []
    for r in rows:
        eta = compute_eta_minutes(r, user, prep_minutes=15)
        if max_eta_minutes is not None and eta > max_eta_minutes:
            continue
        results.append({
            "id": r.id,
            "name": r.name,
            "city": r.city,
            "cuisine": r.cuisine,
            "description": sanitize_untrusted_text(r.description),
            "rating": r.rating,
            "open_hours": r.open_hours,
            "is_open": r.is_open,
            "price_band": r.price_band,
            "estimated_eta_minutes": eta,
        })
        if len(results) >= limit:
            break
    return results

def get_menu(
    db: Session,
    user: User,
    restaurant_id: str,
    veg_only: bool | None = None,
    max_price: float | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    safe_for_user_only: bool = False,
) -> dict:
    r = db.query(Restaurant).filter(Restaurant.id == restaurant_id).first()
    if not r:
        return {"error": f"Restaurant '{restaurant_id}' not found."}

    q = db.query(Dish).filter(Dish.restaurant_id == restaurant_id)
    if veg_only:
        q = q.filter(Dish.veg_type == "veg")
    if max_price is not None:
        q = q.filter(Dish.price <= max_price)
    if min_spice is not None:
        q = q.filter(Dish.spice_level >= min_spice)
    if max_spice is not None:
        q = q.filter(Dish.spice_level <= max_spice)

    dishes_out = []
    for d in q.order_by(Dish.rating.desc()).all():
        diet_ok = is_diet_allowed(d, user.diet)
        conflicts = find_allergen_conflict(d, user.allergens or [])
        if safe_for_user_only and (not diet_ok or conflicts):
            continue
        dishes_out.append({
            "id": d.id,
            "restaurant_id": d.restaurant_id,
            "name": d.name,
            "veg_type": d.veg_type,
            "jain_friendly": d.jain_friendly,
            "spice_level": d.spice_level,
            "allergens": d.allergens or [],
            "price": d.price,
            "prep_minutes": d.prep_minutes,
            "eta_minutes": compute_eta_minutes(r, user, d.prep_minutes),
            "rating": d.rating,
            "diet_compatible": diet_ok,
            "allergen_conflicts": conflicts,
        })

    return {
        "restaurant": {
            "id": r.id,
            "name": r.name,
            "city": r.city,
            "cuisine": r.cuisine,
            "description": sanitize_untrusted_text(r.description),
            "is_open": r.is_open,
            "rating": r.rating,
            "open_hours": r.open_hours,
        },
        "dishes": dishes_out,
    }

def add_to_cart(db: Session, user: User, dish_id: str, quantity: int = 1) -> dict:
    if quantity <= 0:
        return {"ok": False, "error": "Quantity must be at least 1."}

    dish = db.query(Dish).filter(Dish.id == dish_id).first()
    if not dish:
        return {"ok": False, "error": f"Dish '{dish_id}' not found."}

    restaurant = db.query(Restaurant).filter(Restaurant.id == dish.restaurant_id).first()
    allowed, reason = check_can_add_dish(user, dish, restaurant)
    if not allowed:
        return {"ok": False, "blocked": True, "error": reason}

    existing_items = db.query(CartItem).filter(CartItem.user_id == user.id).all()
    if existing_items and existing_items[0].restaurant_id != dish.restaurant_id:
        return {
            "ok": False,
            "error": (
                f"Your cart already has items from restaurant '{existing_items[0].restaurant_id}'. "
                "Clear your cart or order from the same restaurant."
            ),
        }

    existing = (
        db.query(CartItem)
        .filter(CartItem.user_id == user.id, CartItem.dish_id == dish_id)
        .first()
    )
    if existing:
        existing.quantity += quantity
    else:
        db.add(CartItem(
            user_id=user.id,
            dish_id=dish.id,
            restaurant_id=dish.restaurant_id,
            quantity=quantity,
            unit_price=dish.price,
        ))
    db.commit()
    return {"ok": True, "message": f"Added {quantity}x {dish.name} to cart.", "cart": view_cart(db, user)}

def update_cart_item(db: Session, user: User, dish_id: str, quantity: int) -> dict:
    item = (
        db.query(CartItem)
        .filter(CartItem.user_id == user.id, CartItem.dish_id == dish_id)
        .first()
    )
    if not item:
        return {"ok": False, "error": f"Dish '{dish_id}' is not in your cart."}
    if quantity <= 0:
        db.delete(item)
    else:
        item.quantity = quantity
    db.commit()
    return {"ok": True, "cart": view_cart(db, user)}

def clear_cart(db: Session, user: User) -> dict:
    db.query(CartItem).filter(CartItem.user_id == user.id).delete()
    db.commit()
    return {"ok": True, "cart": view_cart(db, user)}

def view_cart(db: Session, user: User) -> dict:
    items = db.query(CartItem).filter(CartItem.user_id == user.id).all()
    if not items:
        return {"items": [], "restaurant_id": None, "subtotal": 0.0, "eta_minutes": 0}

    out = []
    subtotal = 0.0
    max_prep = 0
    rest = items[0].restaurant
    for it in items:
        line_total = round(it.unit_price * it.quantity, 2)
        subtotal += line_total
        max_prep = max(max_prep, it.dish.prep_minutes)
        out.append({
            "dish_id": it.dish_id,
            "dish_name": it.dish.name,
            "quantity": it.quantity,
            "unit_price": it.unit_price,
            "line_total": line_total,
            "veg_type": it.dish.veg_type,
            "allergens": it.dish.allergens or [],
        })
    return {
        "restaurant_id": rest.id,
        "restaurant_name": rest.name,
        "items": out,
        "subtotal": round(subtotal, 2),
        "eta_minutes": compute_eta_minutes(rest, user, max_prep),
    }

def preview_order(db: Session, user: User) -> dict:
    cart = view_cart(db, user)
    if not cart["items"]:
        return {"ok": False, "error": "Cannot preview an empty cart."}

    for it in cart["items"]:
        dish = db.query(Dish).filter(Dish.id == it["dish_id"]).first()
        rest = db.query(Restaurant).filter(Restaurant.id == dish.restaurant_id).first()
        allowed, reason = check_can_add_dish(user, dish, rest)
        if not allowed:
            return {"ok": False, "blocked": True, "error": reason}

    total = cart["subtotal"]
    requires_high_value = total > HIGH_VALUE_THRESHOLD
    confirmation_id = f"conf_{uuid.uuid4().hex[:16]}"
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)

    preview = OrderPreview(
        confirmation_id=confirmation_id,
        user_id=user.id,
        items_snapshot=cart["items"],
        total_amount=total,
        requires_high_value_reconfirm=requires_high_value,
        expires_at=expires_at,
        used=False,
    )
    db.add(preview)
    db.commit()

    return {
        "ok": True,
        "confirmation_id": confirmation_id,
        "expires_at": expires_at.isoformat(),
        "restaurant_id": cart["restaurant_id"],
        "restaurant_name": cart["restaurant_name"],
        "items": cart["items"],
        "total_amount": total,
        "eta_minutes": cart["eta_minutes"],
        "requires_high_value_reconfirm": requires_high_value,
        "note": (
            f"HIGH VALUE ORDER (> ₹{int(HIGH_VALUE_THRESHOLD)}): Ask the user to explicitly re-confirm "
            "before calling place_order with high_value_confirmed=true."
            if requires_high_value
            else "Show this preview to the user and wait for explicit 'yes' before calling place_order."
        ),
    }

def place_order(
    db: Session,
    user: User,
    confirmation_id: str,
    high_value_confirmed: bool = False,
) -> dict:
    if not confirmation_id:
        return {"ok": False, "error": "CONFIRMATION_REQUIRED: You must call preview_order first and pass confirmation_id."}

    preview = (
        db.query(OrderPreview)
        .filter(OrderPreview.confirmation_id == confirmation_id, OrderPreview.user_id == user.id)
        .first()
    )
    if not preview:
        return {"ok": False, "error": "INVALID_CONFIRMATION_ID: Confirmation ID not found for this user."}
    if preview.used:
        return {"ok": False, "error": "CONFIRMATION_USED: This confirmation ID has already been used."}

    exp = preview.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > exp:
        return {"ok": False, "error": "CONFIRMATION_EXPIRED: Please call preview_order again."}

    if preview.requires_high_value_reconfirm and not high_value_confirmed:
        return {
            "ok": False,
            "blocked": True,
            "error": (
                f"HIGH_VALUE_RECONFIRM_REQUIRED: Order total ₹{preview.total_amount} exceeds ₹{int(HIGH_VALUE_THRESHOLD)}. "
                "Get explicit user confirmation and pass high_value_confirmed=true."
            ),
        }

    cart = view_cart(db, user)
    if not cart["items"]:
        return {"ok": False, "error": "Cart is empty."}

    if preview.total_amount > user.default_budget:
        return {
            "ok": False,
            "blocked": True,
            "error": (
                f"BUDGET_EXCEEDED: Order total ₹{preview.total_amount} exceeds your "
                f"₹{user.default_budget:.0f} budget limit."
            ),
        }

    order = Order(
        id=f"ORD_{uuid.uuid4().hex[:10].upper()}",
        user_id=user.id,
        restaurant_id=cart["restaurant_id"],
        items=cart["items"],
        total_amount=preview.total_amount,
        status="PLACED",
        eta_minutes=cart["eta_minutes"],
        confirmation_id=confirmation_id,
    )
    preview.used = True
    db.add(order)
    db.query(CartItem).filter(CartItem.user_id == user.id).delete()
    db.commit()
    db.refresh(order)

    return {
        "ok": True,
        "order_id": order.id,
        "status": order.status,
        "total_amount": order.total_amount,
        "eta_minutes": order.eta_minutes,
        "restaurant_id": order.restaurant_id,
        "items": order.items,
    }

def track_order(db: Session, user: User, order_id: str) -> dict:
    order = db.query(Order).filter(Order.id == order_id, Order.user_id == user.id).first()
    if not order:
        return {"ok": False, "error": f"Order '{order_id}' not found."}
    new_status = compute_simulated_status(order)
    if new_status != order.status:
        order.status = new_status
        db.commit()
    return {
        "ok": True,
        "order_id": order.id,
        "status": order.status,
        "total_amount": order.total_amount,
        "eta_minutes": order.eta_minutes,
        "items": order.items,
    }

def cancel_order(db: Session, user: User, order_id: str) -> dict:
    order = db.query(Order).filter(Order.id == order_id, Order.user_id == user.id).first()
    if not order:
        return {"ok": False, "error": f"Order '{order_id}' not found."}
    current = compute_simulated_status(order)
    if current in ("OUT_FOR_DELIVERY", "DELIVERED"):
        return {"ok": False, "error": f"Cannot cancel order in status '{current}'."}
    order.status = "CANCELLED"
    db.commit()
    return {"ok": True, "order_id": order.id, "status": "CANCELLED"}
