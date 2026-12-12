# Sandbox image for AI-written Python. Built ONCE; every session's container starts from it.
# Libraries are baked in here, so nothing is installed when a session starts.
FROM python:3.12-slim

RUN pip install --no-cache-dir pandas numpy matplotlib seaborn scipy openpyxl tabulate

RUN useradd --uid 1000 --create-home sandbox

ENV MPLBACKEND=Agg \
    HOME=/tmp \
    MPLCONFIGDIR=/tmp/mpl \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Pre-build matplotlib's font cache so the first chart in a session is fast.
RUN MPLCONFIGDIR=/opt/mplcache python -c "import matplotlib.pyplot as plt; plt.figure()" \
    && chmod -R a+rX /opt/mplcache

WORKDIR /workspace
USER 1000

# Root filesystem is read-only at runtime; /tmp and /workspace are small in-memory disks.
CMD ["sh", "-c", "mkdir -p /tmp/mpl && cp -r /opt/mplcache/. /tmp/mpl/ 2>/dev/null; exec sleep infinity"]
