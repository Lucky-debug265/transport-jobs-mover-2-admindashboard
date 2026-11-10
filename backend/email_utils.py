"""Email sending utilities."""
import asyncio
import logging
import smtplib
import ssl
import socket
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

from config import (
    SMTP_FROM_NAME,
    SMTP_INFO_PASSWORD,
    SMTP_INFO_USERNAME,
    SMTP_PORT,
    SMTP_REPLY_TO,
    SMTP_SERVER,
    SMTP_SUPPORT_PASSWORD,
    SMTP_SUPPORT_USERNAME,
    SMTP_USE_SSL,
)

logger = logging.getLogger(__name__)


async def send_email(
    to_email: str,
    subject: str,
    html_body: str,
    category: str = "transactional",
) -> bool:
    """Send email via SMTP with 3-attempt retry on transient failures."""
    if category == "support":
        from_addr = SMTP_SUPPORT_USERNAME
        username = SMTP_SUPPORT_USERNAME
        password = SMTP_SUPPORT_PASSWORD
    else:
        from_addr = SMTP_INFO_USERNAME
        username = SMTP_INFO_USERNAME
        password = SMTP_INFO_PASSWORD

    if not username or not password:
        logger.error(f"SMTP credentials missing for category={category}; skipping email to {to_email}")
        return False

    def _send():
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = f"{SMTP_FROM_NAME} <{from_addr}>"
        msg["To"] = to_email
        if SMTP_REPLY_TO:
            msg["Reply-To"] = SMTP_REPLY_TO
        msg.attach(MIMEText(html_body, "html"))
        if SMTP_USE_SSL:
            with smtplib.SMTP_SSL(SMTP_SERVER, SMTP_PORT, timeout=20) as server:
                server.login(username, password)
                server.sendmail(from_addr, to_email, msg.as_string())
        else:
            with smtplib.SMTP(SMTP_SERVER, SMTP_PORT, timeout=20) as server:
                server.starttls()
                server.login(username, password)
                server.sendmail(from_addr, to_email, msg.as_string())

    delays = [1.0, 2.0, 5.0]
    last_exc: Optional[Exception] = None
    for attempt in range(3):
        try:
            await asyncio.get_event_loop().run_in_executor(None, _send)
            logger.info(f"Email sent via {category} mailbox to {to_email}: {subject}")
            return True
        except (
            ssl.SSLError,
            smtplib.SMTPServerDisconnected,
            smtplib.SMTPConnectError,
            ConnectionResetError,
            ConnectionError,
            TimeoutError,
            socket.timeout,
            OSError,
        ) as e:
            last_exc = e
            logger.warning(f"Transient SMTP failure to {to_email} (attempt {attempt + 1}/3): {e}")
            if attempt < 2:
                await asyncio.sleep(delays[attempt])
            continue
        except smtplib.SMTPResponseException as e:
            last_exc = e
            code = getattr(e, "smtp_code", 0)
            if 400 <= code < 500 and attempt < 2:
                logger.warning(f"Transient SMTP {code} to {to_email} (attempt {attempt + 1}/3): {e}")
                await asyncio.sleep(delays[attempt])
                continue
            logger.error(f"Permanent SMTP {code} to {to_email}: {e}")
            return False
        except Exception as e:
            logger.error(f"Failed to send email to {to_email}: {e}")
            return False

    logger.error(f"Failed to send email to {to_email} after 3 attempts: {last_exc}")
    return False


def email_template(title: str, body: str, cta_text: str = "", cta_url: str = "") -> str:
    """Generate HTML email template with Mover branding."""
    cta_html = ""
    if cta_text and cta_url:
        cta_html = (
            f'<a href="{cta_url}" style="display:inline-block;padding:12px 24px;'
            f'background:#16A34A;color:#fff;text-decoration:none;border-radius:8px;'
            f'font-weight:bold;margin-top:16px;">{cta_text}</a>'
        )
    return f"""
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#f9fafb;padding:0;">
        <div style="background:#16A34A;padding:24px;text-align:center;">
            <h1 style="color:#fff;margin:0;font-size:28px;">Mover</h1>
        </div>
        <div style="padding:32px 24px;background:#fff;">
            <h2 style="color:#111827;margin-top:0;">{title}</h2>
            <div style="color:#374151;font-size:15px;line-height:1.6;">{body}</div>
            <div style="text-align:center;margin-top:24px;">{cta_html}</div>
        </div>
        <div style="padding:16px 24px;text-align:center;color:#6b7280;font-size:12px;">
            <p>&copy; 2025 Mover. All rights reserved.</p>
        </div>
    </div>
    """
