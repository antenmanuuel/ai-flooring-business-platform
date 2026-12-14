"""What the service needs to know about each Claude model: its prices (for cost estimates) and whether thinking can be
turned off. Add a model here before using it; unknown models still work, without a cost estimate or thinking change."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Prices:
    """US dollars per million tokens: input, output, cache reads, 5-minute cache writes (1.25x input)."""

    input: float
    output: float
    cache_read: float
    cache_write: float

    def cost(self, usage: dict | None) -> float | None:
        """The cost of one answer from LangChain usage metadata, whose input_tokens includes cached tokens."""
        if not usage:
            return None
        read, write = cache_tokens(usage)
        plain_input = max((usage.get("input_tokens") or 0) - read - write, 0)
        total = (
            plain_input * self.input
            + (usage.get("output_tokens") or 0) * self.output
            + read * self.cache_read
            + write * self.cache_write
        )
        return round(total / 1_000_000, 6)


@dataclass(frozen=True)
class Model:
    prices: Prices
    # Claude Haiku 5.5 accepts thinking={"type": "disabled"} (at effort high or below); Claude Opus 5.5 rejects it.
    can_disable_thinking: bool = False


# Published prices (November 2026). Claude Haiku 5.5's are for prompts up to 100K tokens; its cache prices follow
# the usual 0.1x read / 1.25x write rule.
MODELS = {
    "claude-opus-5-5": Model(Prices(4.0, 20.0, 0.20, 5.0)),
    "claude-sonnet-5-5": Model(Prices(2.0, 10.0, 0.10, 2.5)),
    "claude-haiku-5-5": Model(Prices(0.10, 0.50, 0.01, 0.125), can_disable_thinking=True),
}
MODEL_PRICES = {name: model.prices for name, model in MODELS.items()}


def can_disable_thinking(model: str) -> bool:
    return MODELS[model].can_disable_thinking if model in MODELS else False


def cost_of(model: str | None, usage: dict | None) -> float | None:
    prices = MODEL_PRICES.get(model or "")
    return prices.cost(usage) if prices else None


def cache_tokens(usage: dict) -> tuple[int, int]:
    """(cache reads, cache writes) from LangChain usage metadata."""
    details = usage.get("input_token_details") or {}
    write = (
        (details.get("cache_creation") or 0)
        + (details.get("ephemeral_5m_input_tokens") or 0)
        + (details.get("ephemeral_1h_input_tokens") or 0)
    )
    return details.get("cache_read") or 0, write
