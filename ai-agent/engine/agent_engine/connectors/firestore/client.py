"""Creating the Firestore client from the project's config.

Credentials (the service account file) are used only here, by the engine.
The AI never sees them; it only sends structured tool arguments.
"""

from __future__ import annotations

import os
import threading
from typing import Any

from ...config import FirestoreConfig

_env_lock = threading.Lock()


def make_client(cfg: FirestoreConfig) -> Any:
    from google.cloud import firestore

    kwargs: dict[str, Any] = {}
    if cfg.database:
        kwargs["database"] = cfg.database

    if cfg.emulator_host:
        from google.auth.credentials import AnonymousCredentials

        # the client reads FIRESTORE_EMULATOR_HOST when it is created; set it only for that moment
        with _env_lock:
            old = os.environ.get("FIRESTORE_EMULATOR_HOST")
            os.environ["FIRESTORE_EMULATOR_HOST"] = cfg.emulator_host
            try:
                return firestore.Client(project=cfg.project_id or "demo-project", credentials=AnonymousCredentials(), **kwargs)
            finally:
                if old is None:
                    os.environ.pop("FIRESTORE_EMULATOR_HOST", None)
                else:
                    os.environ["FIRESTORE_EMULATOR_HOST"] = old

    if cfg.credentials_path:
        from google.oauth2 import service_account

        creds = service_account.Credentials.from_service_account_file(cfg.credentials_path)
        return firestore.Client(project=cfg.project_id or creds.project_id, credentials=creds, **kwargs)

    # Application Default Credentials (e.g. on Google Cloud, or after `gcloud auth application-default login`)
    return firestore.Client(project=cfg.project_id, **kwargs)
