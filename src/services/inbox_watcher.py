"""Background polling watcher for the inbox folder."""
import logging
import threading

from src.config import settings
from src.services.folder_ingest import scan_inbox

logger = logging.getLogger(__name__)


class InboxWatcher:
    def __init__(self):
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self):
        if not settings.inbox_auto_watch:
            return
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name="inbox-watcher", daemon=True)
        self._thread.start()
        logger.info("Inbox watcher started: %s (every %ss)", settings.inbox_dir, settings.inbox_poll_interval)

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=2)

    def _loop(self):
        while not self._stop.wait(settings.inbox_poll_interval):
            try:
                results = scan_inbox()
                for r in results:
                    if r.status == "processed":
                        logger.info("Ingested %s → %s (%s)", r.filename, r.document_id, r.message)
                    elif r.status == "failed":
                        logger.error("Failed %s: %s", r.filename, r.message)
            except Exception:
                logger.exception("Inbox scan error")


watcher = InboxWatcher()
