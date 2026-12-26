import json
import math
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DATA = Path(__file__).resolve().parents[1] / "data" / "twiggy_genie_v1"
IST = timezone(timedelta(hours=5, minutes=30))


def catalog(name):
    rows = json.loads((DATA / f"{name}.json").read_text(encoding="utf8"))
    index = {row["id"]: row for row in rows}
    if len(index) != len(rows):
        raise ValueError(f"Duplicate IDs in {name}")
    return index


restaurants = catalog("restaurants")
dishes = catalog("dishes")
menus = {key: [] for key in restaurants}
for dish in dishes.values():
    menus[dish["restaurant_id"]].append(dish)

evidence = {
    "peanut": r"peanuts?|groundnuts?|moongphali",
    "tree_nut": r"cashews?|kaju|almonds?|badam|pista|pistachios?|walnuts?",
    "dairy": r"milk|curd|paneer|cheese|ghee|cream|butter|yogurt|lassi|malai",
    "egg": r"eggs?|omelette|anda",
    "soy": r"soy|soya|tofu",
    "gluten": r"wheat|naan|roti|bread|paratha|maida",
    "shellfish": r"prawns?|shrimp|crab|lobster",
    "fish": r"fish|salmon|tuna|cod|pomfret|sardines?|anchov(?:y|ies)|rohu|katla|mackerel",
}


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Profile(Input):
    address: str = Field("City centre", min_length=1, max_length=220)
    city: Literal["Bengaluru", "Delhi", "Mumbai", "Pune", "Chennai", "Hyderabad"]
    diet: Literal["veg", "nonveg", "jain", "eggetarian", "all"]
    allergens: list[str] = Field(default_factory=list, max_length=32)
    budget: int | None = Field(None, gt=0, le=100000)
    exclusive: bool = False
    max_eta: int | None = Field(None, gt=0)
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)


def normalize(value):
    term = value.strip().lower().replace(" ", "_")
    if term in ("tree_nuts", "nut", "nuts"):
        return "tree_nut"
    if term in evidence:
        return term
    for key, pattern in evidence.items():
        if re.fullmatch(pattern, term):
            return key
    raise ValueError("Unknown allergen")


def exclusions(values):
    result = {normalize(value) for value in values}
    if any(value.strip().lower() in ("nut", "nuts") for value in values):
        result.add("peanut")
    return result


def service_hours(r, city):
    if not r or r.get("city") != city or not r.get("is_open"):
        return None
    try:
        start, end = [
            datetime.strptime(s, "%H:%M").time() for s in r["open_hours"].split("-")
        ]
    except (KeyError, ValueError, AttributeError):
        return None
    return (start, end) if start != end else None


def available(r, city, now):
    hours = service_hours(r, city)
    if not hours:
        return False
    start, end = hours
    t = now.astimezone(IST).time()
    return start <= t < end if start <= end else t >= start or t < end


def next_city_opening(city, instant):
    """Return a reopening only when the whole city is currently closed."""
    local = instant.astimezone(IST)
    openings = []
    for r in restaurants.values():
        hours = service_hours(r, city)
        if not hours:
            continue
        if available(r, city, local):
            return None
        start = datetime.combine(local.date(), hours[0], IST)
        openings.append(start if start > local else start + timedelta(days=1))
    return min(openings, default=None)


def eligible(d, p):
    if p.diet == "nonveg" and d["veg_type"] != "nonveg":
        return False
    if p.diet == "eggetarian" and d["veg_type"] == "nonveg":
        return False
    if p.diet in ("veg", "jain") and d["veg_type"] != "veg":
        return False
    name = d["name"].lower()
    if p.diet not in ("nonveg", "all") and re.search(
        r"\b(chicken|fish|prawn|mutton|crab|meat|beef|pork|shrimp|lamb)\b", name
    ):
        return False
    if p.diet == "jain" and (
        not d["jain_friendly"] or re.search(r"\b(onion|garlic|potato|aloo)\b", name)
    ):
        return False
    tags = d.get("allergens")
    if not isinstance(tags, list) or any(a not in evidence for a in tags):
        return False
    excluded = set(p.allergens)
    if p.diet in ("veg", "jain"):
        excluded.add("egg")
    if "egg" in excluded and d["veg_type"] == "egg":
        return False
    description = restaurants.get(d["restaurant_id"], {}).get("description", "").lower()
    if excluded and re.search(
        r"\b(contains|includes|made with|may contain|traces of)\b", description
    ):
        name += " " + description
    return not any(
        a in tags or re.search(rf"\b({evidence[a]})\b", name) for a in excluded
    )


def travel(r, p):
    if p.lat is None:
        return None
    x, y, delta = map(math.radians, (r["lat"], p.lat, r["lng"] - p.lng))
    h = (
        math.sin((x - y) / 2) ** 2
        + math.cos(x) * math.cos(y) * math.sin(delta / 2) ** 2
    )
    return math.ceil(4 * 12742 * math.asin(math.sqrt(min(1, h))))


def prices(cart):
    """Price the same dish quantities for the invitation and the final bill."""
    subtotal = sum(dishes[key]["price"] * q * 100 for key, q in cart.items())
    fee = 2000 * len({dishes[key]["restaurant_id"] for key in cart})
    tax = subtotal * 5 // 100
    return {
        "subtotal_paise": subtotal,
        "delivery_paise": fee,
        "tax_paise": tax,
        "total_paise": subtotal + tax + fee,
    }


def bill(cart, p):
    lines = [dict(dishes[key], quantity=q) for key, q in cart.items()]
    amounts = prices(cart)
    total = amounts["total_paise"]
    eta = None
    conflicts = []
    if lines:
        r = restaurants[lines[0]["restaurant_id"]]
        minutes = travel(r, p)
        if minutes is not None:
            eta = minutes + max(d["prep_minutes"] for d in lines)
        if p.max_eta and (eta is None or eta > p.max_eta):
            conflicts.append("ADDRESS_REQUIRED" if eta is None else "ETA_EXCEEDED")
        if p.budget and total >= p.budget * 100 + (0 if p.exclusive else 1):
            conflicts.append("BUDGET_EXCEEDED")
    return {
        "items": lines,
        **amounts,
        "estimated_minutes": eta,
        "conflicts": conflicts,
    }


def availability_bounds(profile, limits, servings, instant):
    """Explain competing preferences without returning ineligible menu items."""
    budget = limits.get("cap", math.inf)
    if profile.budget is not None:
        budget = min(budget, profile.budget * 100 - int(profile.exclusive))
    eta = profile.max_eta or math.inf
    spice = limits.get("spice")
    pairs = []
    for key, restaurant in restaurants.items():
        if not available(restaurant, profile.city, instant):
            continue
        for dish in menus[key]:
            if not eligible(dish, profile):
                continue
            if spice in (1, 2) and dish["spice_level"] < 3 + spice:
                continue
            if spice == -1 and dish["spice_level"] > 2:
                continue
            receipt = bill({dish["id"]: servings}, profile)
            pairs.append((receipt["total_paise"], receipt["estimated_minutes"]))
    return {
        "servings": servings,
        "minimum_total_paise": min((cost for cost, _ in pairs), default=None),
        "fastest_in_budget": min(
            (
                minutes
                for cost, minutes in pairs
                if cost <= budget and minutes is not None
            ),
            default=None,
        ),
        "cheapest_on_time_paise": min(
            (cost for cost, minutes in pairs if minutes is not None and minutes <= eta),
            default=None,
        ),
    }
