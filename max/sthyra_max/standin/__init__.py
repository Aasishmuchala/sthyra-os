"""The stand-in for 3ds Max: the same interface the carrier will offer, over in-memory scenes."""

from .maxlink import MaxCallError, MaxCallResult, MaxEvent, MaxInstanceInfo, StandInMaxLink

__all__ = ["MaxCallError", "MaxCallResult", "MaxEvent", "MaxInstanceInfo", "StandInMaxLink"]
