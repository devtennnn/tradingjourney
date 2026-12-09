"""The one decision object every part of AURUM returns (spec section 6). Validation here is the contract:
a BUY / SELL that is missing a level, has a stop on the wrong side or a negative R:R is rejected, so a broken
engine can never publish a half-built trade."""
from datetime import datetime
from enum import Enum

from pydantic import BaseModel, Field, model_validator


class Decision(str, Enum):
    BUY = "BUY"
    SELL = "SELL"
    WAIT = "WAIT"
    DATA_UNAVAILABLE = "DATA_UNAVAILABLE"


class Bias(str, Enum):
    BULLISH = "BULLISH"
    BEARISH = "BEARISH"
    NEUTRAL = "NEUTRAL"


class DataQuality(str, Enum):
    VERIFIED = "VERIFIED"
    DEGRADED = "DEGRADED"
    STALE = "STALE"
    UNAVAILABLE = "UNAVAILABLE"


class Timeframe(str, Enum):
    M5 = "M5"
    M15 = "M15"
    H1 = "H1"
    H4 = "H4"
    D1 = "D1"


class EntryZone(BaseModel):
    low: float = Field(gt=0)
    high: float = Field(gt=0)

    @model_validator(mode="after")
    def _order(self):
        if self.low > self.high:
            raise ValueError("entry_zone.low must be <= high")
        return self


class DecisionObject(BaseModel):
    instrument: str = "XAUUSD"
    decision: Decision
    timeframe: Timeframe = Timeframe.M15
    setup_score: int = Field(default=0, ge=0, le=100)
    entry_zone: EntryZone | None = None
    stop_loss: float | None = Field(default=None, gt=0)
    take_profit: list[float] = Field(default_factory=list)
    risk_reward: float | None = Field(default=None, ge=0)
    market_bias: Bias = Bias.NEUTRAL
    strategy: str | None = None
    evidence: list[str] = Field(default_factory=list)
    invalidation_conditions: list[str] = Field(default_factory=list)
    rejection_reasons: list[str] = Field(default_factory=list)
    data_quality: DataQuality = DataQuality.VERIFIED
    created_at: datetime | None = None
    expires_at: datetime | None = None

    @model_validator(mode="after")
    def _consistent(self):
        if self.instrument != "XAUUSD":
            raise ValueError("only XAUUSD is supported in this release")
        if self.decision in (Decision.BUY, Decision.SELL):
            if self.entry_zone is None or self.stop_loss is None or not self.take_profit or self.risk_reward is None:
                raise ValueError("a BUY / SELL needs entry_zone, stop_loss, take_profit and risk_reward")
            if not self.strategy or not self.evidence or not self.invalidation_conditions:
                raise ValueError("a BUY / SELL needs a strategy, evidence and invalidation conditions")
            if self.rejection_reasons:
                raise ValueError("a decision with rejection reasons cannot be BUY / SELL")
            if self.data_quality != DataQuality.VERIFIED:
                raise ValueError("a BUY / SELL needs VERIFIED data")
            if self.created_at is None or self.expires_at is None or self.expires_at <= self.created_at:
                raise ValueError("a BUY / SELL needs created_at < expires_at")
            buy = self.decision == Decision.BUY
            z = self.entry_zone
            if buy and not (self.stop_loss < z.low and all(tp > z.high for tp in self.take_profit)):
                raise ValueError("BUY: stop below the entry zone, targets above it")
            if not buy and not (self.stop_loss > z.high and all(tp < z.low for tp in self.take_profit)):
                raise ValueError("SELL: stop above the entry zone, targets below it")
        if self.decision == Decision.DATA_UNAVAILABLE and self.data_quality == DataQuality.VERIFIED:
            raise ValueError("DATA_UNAVAILABLE cannot carry VERIFIED data quality")
        return self
