"""agent_engine: a plug-in AI agent engine.

An LLM decides which tools to call; the engine runs them safely, feeds results back
and loops until the task is done, streaming progress events the whole time.
"""

from .agent import Agent, SessionBusyError
from .config import AgentConfig, ModelConfig, ToolSettings
from .events import Event
from .interactions import Answer, Interaction
from .runner import RunResult
from .tools.base import Tool, ToolContext, tool

__all__ = [
    "Agent",
    "AgentConfig",
    "Answer",
    "Event",
    "Interaction",
    "ModelConfig",
    "RunResult",
    "SessionBusyError",
    "Tool",
    "ToolContext",
    "ToolSettings",
    "tool",
]
__version__ = "0.1.0"
