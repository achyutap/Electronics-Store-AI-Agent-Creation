# The engine as an HTTP service.
#
#   docker build -t agent-engine .
#   docker run -p 8000:8000 \
#     -v /var/run/docker.sock:/var/run/docker.sock \   # only if run_python is used (see note)
#     -v ./config:/config -e AGENT_CONFIG=/config/agent.yaml -e AGENT_API_KEY=... \
#     -e GROQ_API_KEY=... agent-engine
#
# Note: to start sandbox containers, the service needs the host's Docker socket.
# Whoever controls that socket controls the host, so only the engine (never the AI's
# code) talks to it; AI code runs in separate locked-down containers. If you prefer
# not to mount the socket, run the service directly on the host with `python -m server`.

FROM python:3.12-slim

COPY --from=docker:cli /usr/local/bin/docker /usr/local/bin/docker

WORKDIR /app
COPY pyproject.toml README.md ./
COPY agent_engine ./agent_engine
COPY server ./server
RUN pip install --no-cache-dir ".[all]"

ENV PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["python", "-m", "server", "--host", "0.0.0.0", "--port", "8000"]
