"""send_email: send a mail through the project's SMTP server, optionally with workspace files attached.

Requires approval by default: the user sees the exact recipients, subject and body first.
The SMTP password is read from an environment variable and never shown to the AI.
"""

from __future__ import annotations

import mimetypes
import smtplib
import ssl
from email.message import EmailMessage

from ...config import EmailConfig
from ..base import Tool, ToolContext, tool

MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024


def make_send_email(cfg: EmailConfig) -> Tool:
    @tool(
        name="send_email",
        requires_approval=True,
        timeout=60,
        status_text=lambda a: f"Sending email to {', '.join(a.get('to') or [])}…",
    )
    def send_email(to: list[str], subject: str, body: str, ctx: ToolContext, attachments: list[str] | None = None, html: bool = False) -> dict:
        """Send an email. Files from your workspace (e.g. a chart you saved) can be attached by file name.

        Args:
            to: Recipient email addresses.
            subject: Subject line.
            body: The message text (plain text unless html is true).
            attachments: Workspace file names to attach, e.g. ["chart.png"].
            html: Set true if body is HTML.
        """
        if not to:
            raise ValueError("at least one recipient is required")
        if cfg.allowed_domains:
            bad = [a for a in to if a.rsplit("@", 1)[-1].lower() not in {d.lower() for d in cfg.allowed_domains}]
            if bad:
                raise ValueError(f"recipients not allowed by this project: {bad}. Allowed domains: {cfg.allowed_domains}")

        msg = EmailMessage()
        msg["From"] = cfg.from_addr
        msg["To"] = ", ".join(to)
        msg["Subject"] = subject
        if html:
            msg.set_content("This email contains HTML.")
            msg.add_alternative(body, subtype="html")
        else:
            msg.set_content(body)

        for name in attachments or []:
            path = ctx.workspace.path(name)
            if not path.is_file():
                raise FileNotFoundError(f"attachment '{name}' is not in the workspace")
            if path.stat().st_size > MAX_ATTACHMENT_BYTES:
                raise ValueError(f"attachment '{name}' is larger than 20 MB")
            ctype, _ = mimetypes.guess_type(path.name)
            maintype, subtype = (ctype or "application/octet-stream").split("/", 1)
            msg.add_attachment(path.read_bytes(), maintype=maintype, subtype=subtype, filename=path.name)

        with smtplib.SMTP(cfg.smtp_host, cfg.smtp_port, timeout=30) as smtp:
            if cfg.starttls:
                smtp.starttls(context=ssl.create_default_context())
            if cfg.username:
                smtp.login(cfg.username, cfg.password() or "")
            smtp.send_message(msg)
        return {"sent": True, "to": to, "subject": subject, "attachments": attachments or []}

    return send_email
