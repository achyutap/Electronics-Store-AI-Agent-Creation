"""Configuration for one project using the engine.

Every project describes itself with one YAML file (or builds an AgentConfig in code):
which AI models to use, which tools are on, limits, database and email settings.
Values like ${MY_VAR} inside the YAML are replaced with environment variables, so
secrets never have to be written in the file itself.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic import BaseModel, Field, field_validator


class ModelConfig(BaseModel):
    """One AI model. Several of them form a fallback chain (tried in order)."""

    model: str  # LiteLLM model string, e.g. "groq/llama-3.3-70b-versatile"
    api_key_env: str | None = None  # name of env var holding the key (LiteLLM also auto-reads standard ones)
    api_base: str | None = None
    temperature: float = 0.2
    timeout: float = 60  # seconds to wait for one AI reply
    max_retries: int = 1  # retries on the same model before moving to the next one
    extra: dict[str, Any] = Field(default_factory=dict)  # passed straight to litellm

    def api_key(self) -> str | None:
        return os.environ.get(self.api_key_env) if self.api_key_env else None


class ToolSettings(BaseModel):
    """Per-project override for one tool. None means 'keep the tool's own default'."""

    enabled: bool | None = None
    requires_approval: bool | None = None
    timeout: float | None = None  # hard timeout: the tool is always stopped after this
    soft_timeout: float | None = None  # after this the user is asked "keep waiting?"
    options: dict[str, Any] = Field(default_factory=dict)  # tool-specific settings


class LimitsConfig(BaseModel):
    max_steps: int = 15  # one step = one AI reply (with its tool calls)
    step_extension: int = 10  # steps added when the user clicks "continue"
    on_max_steps: Literal["ask", "summarize"] = "ask"
    interaction_timeout: float = 600  # seconds to wait for a user answer before using the default
    run_timeout: float = 1800  # whole prompt, including waiting for the user
    inline_rows: int = 50  # tables up to this many rows are sent to the AI in full
    preview_rows: int = 20  # rows shown to the AI when a table is too big
    max_output_chars: int = 8000  # longer tool output is saved to a file and cut for the AI


class SessionConfig(BaseModel):
    idle_timeout_minutes: float = 30  # session (history + files + sandbox) deleted after this
    keep_turns: int = 4  # last N prompts kept in detail; older ones become a short summary


class FirestoreConfig(BaseModel):
    enabled: bool = False
    project_id: str | None = None
    credentials_path: str | None = None  # service account JSON; None = Application Default Credentials
    emulator_host: str | None = None  # e.g. "localhost:8080" for the local emulator
    database: str | None = None  # non-default database id
    sample_size: int = 20  # documents sampled by firestore_explore to guess fields
    max_docs: int = 50_000  # most documents one query may fetch


class EmailConfig(BaseModel):
    enabled: bool = False
    smtp_host: str = "localhost"
    smtp_port: int = 587
    username: str | None = None
    password_env: str | None = None
    from_addr: str = "agent@localhost"
    starttls: bool = True
    allowed_domains: list[str] = Field(default_factory=list)  # empty = any recipient

    def password(self) -> str | None:
        return os.environ.get(self.password_env) if self.password_env else None


class SandboxConfig(BaseModel):
    enabled: bool = True  # run_python is only offered if Docker is actually available
    image: str = "agent-engine-sandbox:latest"
    memory: str = "1g"
    cpus: float = 1.0
    pids: int = 128
    workspace_size: str = "256m"  # in-memory disk inside the container
    pool_size: int = 2  # pre-started idle containers for instant start
    max_file_mb: float = 50  # bigger files created by scripts are not copied back


class RemoteToolConfig(BaseModel):
    """A tool that lives in another app (any language), called over HTTP."""

    name: str
    description: str
    parameters: dict[str, Any] = Field(default_factory=lambda: {"type": "object", "properties": {}})
    url: str
    headers: dict[str, str] = Field(default_factory=dict)
    requires_approval: bool = False
    timeout: float = 30


class AgentConfig(BaseModel):
    name: str = "default"
    system_prompt: str = ""  # extra instructions for this project
    models: list[ModelConfig]
    data_dir: str = "./agent_data"  # SQLite database + session workspaces
    limits: LimitsConfig = Field(default_factory=LimitsConfig)
    session: SessionConfig = Field(default_factory=SessionConfig)
    tools: dict[str, ToolSettings] = Field(default_factory=dict)
    masked_fields: list[str] = Field(default_factory=list)  # "password" or "users.phone"
    firestore: FirestoreConfig = Field(default_factory=FirestoreConfig)
    email: EmailConfig = Field(default_factory=EmailConfig)
    sandbox: SandboxConfig = Field(default_factory=SandboxConfig)
    remote_tools: list[RemoteToolConfig] = Field(default_factory=list)

    @field_validator("models", mode="before")
    @classmethod
    def _models_from_strings(cls, v: Any) -> Any:
        if isinstance(v, str):
            v = [v]
        return [{"model": m} if isinstance(m, str) else m for m in v]

    @field_validator("models")
    @classmethod
    def _need_one_model(cls, v: list[ModelConfig]) -> list[ModelConfig]:
        if not v:
            raise ValueError("at least one model is required")
        return v

    @field_validator("tools", mode="before")
    @classmethod
    def _tools_shorthand(cls, v: Any) -> Any:
        # allow `run_python: false` as shorthand for `run_python: {enabled: false}`
        if isinstance(v, dict):
            return {k: ({"enabled": s} if isinstance(s, bool) else (s or {})) for k, s in v.items()}
        return v

    @classmethod
    def from_yaml(cls, path: str | Path) -> "AgentConfig":
        path = Path(path)
        raw = _expand_env(path.read_text(encoding="utf-8"))
        data = yaml.safe_load(raw) or {}
        cfg = cls.model_validate(data)
        # relative paths in the file are relative to the file, not to where Python runs
        base = path.parent
        if not Path(cfg.data_dir).is_absolute():
            cfg.data_dir = str((base / cfg.data_dir).resolve())
        if cfg.firestore.credentials_path and not Path(cfg.firestore.credentials_path).is_absolute():
            cfg.firestore.credentials_path = str((base / cfg.firestore.credentials_path).resolve())
        return cfg


_ENV_PATTERN = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}")


def _expand_env(text: str) -> str:
    """Replace ${VAR} and ${VAR:-default} with environment values."""

    def repl(m: re.Match[str]) -> str:
        return os.environ.get(m.group(1), m.group(2) if m.group(2) is not None else "")

    return _ENV_PATTERN.sub(repl, text)
