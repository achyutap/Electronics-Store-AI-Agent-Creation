"""HTTP service around the engine, for projects in any language.

Start:   python -m server            (reads AGENT_SERVER_CONFIG or AGENT_CONFIG, see INTEGRATION_GUIDE.md)

Every request (except /health) needs the project's API key:
    X-API-Key: <key>      or      Authorization: Bearer <key>
The key decides which project (agent config) the request belongs to, so one server can
host several projects, each with its own data folder, tools and models.

Endpoints (all JSON):
  GET    /health
  GET    /v1/tools                               tools of this project
  POST   /v1/sessions            {session_id?}   create (or reuse) a session
  DELETE /v1/sessions/{sid}                      delete history, files and sandbox
  GET    /v1/sessions/{sid}/runs                 prompts of a session
  GET    /v1/sessions/{sid}/files                files in the session workspace
  GET    /v1/sessions/{sid}/files/{name}         download a file (chart, csv…)
  POST   /v1/runs                {prompt, session_id?, wait?}   start a prompt
  GET    /v1/runs/{run_id}                       status, answer, steps, pending questions
  GET    /v1/runs/{run_id}/events?after=N        live events (Server-Sent Events)
  POST   /v1/runs/{run_id}/cancel
  POST   /v1/interactions/{id}   {choice, text?} answer approve/reject, continue/stop, …
"""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import os
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, AsyncIterator

import yaml
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from agent_engine import Agent, AgentConfig, SessionBusyError
from agent_engine.workspace import WorkspacePathError

log = logging.getLogger("agent_engine.server")


class SessionIn(BaseModel):
    session_id: str | None = None


class RunIn(BaseModel):
    prompt: str = Field(min_length=1, max_length=20000)
    session_id: str | None = None
    wait: bool = False  # true: block until finished and return the result


class AnswerIn(BaseModel):
    choice: str
    text: str | None = None


@dataclass
class Project:
    name: str
    agent: Agent
    api_key: str | None  # None only when auth is explicitly disabled (local development)


def load_projects() -> dict[str, Project]:
    """Read the server config.

    Several projects:  AGENT_SERVER_CONFIG=server.yaml
        projects:
          shop:
            config: ./shop-agent.yaml
            api_key_env: SHOP_API_KEY
    One project:        AGENT_CONFIG=agent.yaml  AGENT_API_KEY=...   (AGENT_AUTH=none to disable, dev only)
    """
    projects: dict[str, Project] = {}
    server_cfg = os.environ.get("AGENT_SERVER_CONFIG")
    if server_cfg:
        path = Path(server_cfg)
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        for name, p in (data.get("projects") or {}).items():
            cfg_path = Path(p["config"])
            if not cfg_path.is_absolute():
                cfg_path = path.parent / cfg_path
            cfg = AgentConfig.from_yaml(cfg_path)
            cfg.name = name
            key = os.environ.get(p.get("api_key_env", "")) if p.get("api_key_env") else None
            if not key and not p.get("auth_disabled"):
                raise RuntimeError(f"project '{name}': set the API key env var {p.get('api_key_env')!r} (or auth_disabled: true for local dev)")
            projects[name] = Project(name, Agent(cfg), key)
    else:
        cfg_file = os.environ.get("AGENT_CONFIG", "agent.yaml")
        cfg = AgentConfig.from_yaml(cfg_file)
        key = os.environ.get("AGENT_API_KEY")
        if not key and os.environ.get("AGENT_AUTH") != "none":
            raise RuntimeError("set AGENT_API_KEY (or AGENT_AUTH=none for local development only)")
        projects[cfg.name] = Project(cfg.name, Agent(cfg), key)
    return projects


def create_app(projects: dict[str, Project] | None = None) -> FastAPI:
    state: dict[str, dict[str, Project]] = {"projects": projects or {}}

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if not state["projects"]:
            state["projects"] = load_projects()
        for p in state["projects"].values():
            await p.agent.start()
        yield
        for p in state["projects"].values():
            await p.agent.aclose()
            p.agent.store.close()

    app = FastAPI(title="Agent Engine", version="0.1.0", lifespan=lifespan)

    # ------------------------------------------------------------------ auth
    def project(x_api_key: str | None = Header(None), authorization: str | None = Header(None)) -> Project:
        key = x_api_key or (authorization[7:] if authorization and authorization.lower().startswith("bearer ") else None)
        for p in state["projects"].values():
            if p.api_key is None:
                if len(state["projects"]) == 1:
                    return p
                continue
            if key and hmac.compare_digest(key.encode(), p.api_key.encode()):
                return p
        raise HTTPException(401, "missing or invalid API key")

    def run_or_404(p: Project, run_id: str) -> dict[str, Any]:
        r = p.agent.get_run(run_id)
        if r is None:
            raise HTTPException(404, "run not found")
        return r

    def session_or_404(p: Project, sid: str) -> Any:
        try:
            if not p.agent.sessions.exists(sid):
                raise HTTPException(404, "session not found")
            return p.agent.sessions.get_or_create(sid)
        except ValueError as e:
            raise HTTPException(400, str(e)) from None

    # ------------------------------------------------------------------ routes
    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "ok": True,
            "projects": {
                n: {"sandbox": p.agent.sandbox.info() if p.agent.sandbox else None, "tools": [t.name for t in p.agent.registry.enabled()]}
                for n, p in state["projects"].items()
            },
        }

    @app.get("/v1/tools")
    async def tools(p: Project = Depends(project)) -> list[dict[str, Any]]:
        return p.agent.tools_info()

    @app.post("/v1/sessions", status_code=201)
    async def create_session(body: SessionIn, p: Project = Depends(project)) -> dict[str, Any]:
        try:
            s = p.agent.sessions.get_or_create(body.session_id)
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        return {"session_id": s.id}

    @app.delete("/v1/sessions/{sid}")
    async def delete_session(sid: str, p: Project = Depends(project)) -> dict[str, Any]:
        s = session_or_404(p, sid)
        if s.lock.locked():
            raise HTTPException(409, "session is busy; cancel its run first")
        await p.agent.sessions.delete(sid)
        return {"deleted": sid}

    @app.get("/v1/sessions/{sid}/runs")
    async def session_runs(sid: str, p: Project = Depends(project)) -> list[dict[str, Any]]:
        session_or_404(p, sid)
        return p.agent.store.list_runs(sid)

    @app.get("/v1/sessions/{sid}/files")
    async def session_files(sid: str, p: Project = Depends(project)) -> list[dict[str, Any]]:
        return session_or_404(p, sid).workspace.files()

    @app.get("/v1/sessions/{sid}/files/{name:path}")
    async def session_file(sid: str, name: str, p: Project = Depends(project)) -> FileResponse:
        s = session_or_404(p, sid)
        try:
            path = s.workspace.path(name)
        except WorkspacePathError:
            raise HTTPException(400, "invalid file name") from None
        if not path.is_file():
            raise HTTPException(404, "file not found")
        return FileResponse(path, filename=path.name)

    @app.post("/v1/runs", status_code=202)
    async def start_run(body: RunIn, p: Project = Depends(project)) -> dict[str, Any]:
        try:
            run_id, sid = await p.agent.start_run(body.prompt, body.session_id)
        except SessionBusyError as e:
            raise HTTPException(409, str(e)) from None
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        if body.wait:
            task = p.agent._tasks.get(run_id)
            if task is not None:
                await asyncio.shield(task)
            return {"run_id": run_id, "session_id": sid, **(p.agent.get_run(run_id) or {})}
        return {"run_id": run_id, "session_id": sid, "events_url": f"/v1/runs/{run_id}/events", "status_url": f"/v1/runs/{run_id}"}

    @app.get("/v1/runs/{run_id}")
    async def get_run(run_id: str, p: Project = Depends(project)) -> dict[str, Any]:
        return run_or_404(p, run_id)

    @app.post("/v1/runs/{run_id}/cancel")
    async def cancel_run(run_id: str, p: Project = Depends(project)) -> dict[str, Any]:
        run_or_404(p, run_id)
        return {"cancelled": await p.agent.cancel_run(run_id)}

    @app.get("/v1/runs/{run_id}/events")
    async def run_events(run_id: str, request: Request, after: int = 0, p: Project = Depends(project)) -> StreamingResponse:
        run_or_404(p, run_id)
        last_id = request.headers.get("last-event-id")
        if last_id and last_id.isdigit():
            after = max(after, int(last_id))

        async def stream() -> AsyncIterator[str]:
            it = p.agent.events(run_id, after).__aiter__()
            nxt: asyncio.Future[Any] = asyncio.ensure_future(it.__anext__())
            try:
                while True:
                    done, _ = await asyncio.wait({nxt}, timeout=15)
                    if not done:
                        yield ": ping\n\n"  # keeps proxies from closing the connection
                        continue
                    try:
                        ev = nxt.result()
                    except StopAsyncIteration:
                        break
                    yield f"id: {ev.seq}\nevent: {ev.type}\ndata: {json.dumps(ev.to_dict(), default=str)}\n\n"
                    if ev.type == "final":
                        break
                    nxt = asyncio.ensure_future(it.__anext__())
            finally:
                if not nxt.done():
                    nxt.cancel()
                await it.aclose()

        return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @app.post("/v1/interactions/{interaction_id}")
    async def answer(interaction_id: str, body: AnswerIn, p: Project = Depends(project)) -> dict[str, Any]:
        try:
            it = p.agent.answer(interaction_id, body.choice, body.text)
        except KeyError:
            raise HTTPException(404, "no pending question with this id (already answered or timed out)") from None
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        return {"ok": True, "run_id": it.run_id, "kind": it.kind, "choice": body.choice}

    return app


app = create_app()
