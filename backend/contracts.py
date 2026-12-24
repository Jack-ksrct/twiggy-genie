"""MCP structured output contracts. All bill amounts are in paise."""

from typing import NotRequired

from typing_extensions import TypedDict


class Restaurant(TypedDict):
    id: str
    name: str
    open_hours: str
    rating: float
    cuisine: str
    provisional_minutes: int | None


class Availability(TypedDict):
    servings: int
    minimum_total_paise: int | None
    fastest_in_budget: int | None
    cheapest_on_time_paise: int | None


class Dish(TypedDict):
    id: str
    restaurant_id: str
    name: str
    price: int
    rating: float
    prep_minutes: int
    veg_type: str
    jain_friendly: bool
    allergens: list[str]
    spice_level: int
    quantity: NotRequired[int]
    estimated_minutes: NotRequired[int]
    total_paise: NotRequired[int]


class Menu(TypedDict):
    dishes: list[Dish]


class UpcomingMenu(Menu):
    restaurant: Restaurant


class Upcoming(TypedDict):
    opens_at: str
    menus: list[UpcomingMenu]


class Restaurants(TypedDict):
    restaurants: list[Restaurant]
    availability: NotRequired[Availability | None]
    upcoming: NotRequired[Upcoming | None]


class Delivery(TypedDict):
    restaurant_id: str
    restaurant_name: str
    estimated_minutes: int | None
    delivery_paise: int
    total_paise: int


class Bill(TypedDict):
    items: list[Dish]
    # FastMCP serializes absent top-level fields as null on single-kitchen bills.
    deliveries: NotRequired[list[Delivery] | None]
    restaurant_name: NotRequired[str | None]
    version: int
    subtotal_paise: int
    tax_paise: int
    delivery_paise: int
    total_paise: int
    estimated_minutes: int | None
    conflicts: list[str]
    city: str
    coordinates: list[float]
    destination: str
    limits: dict


class Quote(TypedDict):
    confirmation_id: str
    expires: float
    receipt: Bill
    web: NotRequired[bool]
    grouped: NotRequired[bool]


class PlacementResult(TypedDict, total=False):
    second_confirmation: bool | None
    order_id: str | None
    confirmation_id: str | None
    receipt: Bill | None
    created: float | None
    status: str | None
    cancelled: bool | None
    remaining_minutes: int | None


class Order(TypedDict):
    order_id: str
    confirmation_id: str
    receipt: Bill
    created: float
    status: str
    cancelled: bool
    remaining_minutes: int
