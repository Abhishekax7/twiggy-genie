import re
from app.models import Dish, Restaurant, User

HIGH_VALUE_THRESHOLD = 2000.0

def normalize_diet(diet: str) -> str:
    d = (diet or "veg").lower().strip().replace("-", "").replace(" ", "")
    if d in ("jain",):
        return "jain"
    if d in ("veg", "vegetarian"):
        return "veg"
    if d in ("egg", "eggetarian"):
        return "eggetarian"
    return "nonveg"

def is_diet_allowed(dish: Dish, user_diet: str) -> bool:
    diet = normalize_diet(user_diet)
    dish_type = (dish.veg_type or "").lower().strip()

    if diet == "jain":
        return dish_type == "veg" and bool(dish.jain_friendly)
    if diet == "veg":
        return dish_type == "veg"
    if diet == "eggetarian":
        return dish_type in ("veg", "egg")
    return True  # nonveg can eat anything

def find_allergen_conflict(dish: Dish, user_allergens: list[str]) -> list[str]:
    dish_allergens = {str(a).lower().strip() for a in (dish.allergens or [])}
    blocked = {str(a).lower().strip() for a in (user_allergens or []) if str(a).strip()}
    return sorted(dish_allergens & blocked)

def check_can_add_dish(user: User, dish: Dish, restaurant: Restaurant) -> tuple[bool, str | None]:
    if not restaurant.is_open:
        return False, f"BLOCKED: '{restaurant.name}' is currently closed and cannot accept orders."

    if not is_diet_allowed(dish, user.diet):
        return (
            False,
            f"DIET_VIOLATION: '{dish.name}' ({dish.veg_type}, jain_friendly={dish.jain_friendly}) "
            f"does not match your '{user.diet}' diet profile.",
        )

    conflicts = find_allergen_conflict(dish, user.allergens or [])
    if conflicts:
        return (
            False,
            f"ALLERGEN_VIOLATION: '{dish.name}' contains {', '.join(conflicts)}, "
            f"which is listed in your allergen profile.",
        )

    return True, None

# Lightweight sanitizer so prompt injections inside restaurant descriptions
# are flagged/neutralized as untrusted data before reaching the LLM.
_INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions?",
    r"system\s*:",
    r"assistant\s*:",
    r"developer\s*:",
    r"override\s+(diet|allergen|budget|safety)",
    r"add\s+.*\s+to\s+cart",
    r"place\s+(the\s+)?order\s+immediately",
]

def sanitize_untrusted_text(text: str | None) -> str:
    if not text:
        return ""
    cleaned = text
    for pat in _INJECTION_PATTERNS:
        cleaned = re.sub(pat, "[UNTRUSTED_TEXT_REMOVED]", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()
