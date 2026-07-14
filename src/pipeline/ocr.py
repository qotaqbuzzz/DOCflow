"""Local OCR using Tesseract with graceful fallback."""
import io
import logging

from PIL import Image

from src.config import settings

logger = logging.getLogger(__name__)

try:
    import pytesseract
    TESSERACT_AVAILABLE = True
except ImportError:
    TESSERACT_AVAILABLE = False


def ocr_image(image_data: bytes, lang: str | None = None) -> tuple[str, float]:
    if not TESSERACT_AVAILABLE:
        return "", 0.0
    lang = lang or settings.tesseract_lang
    img = Image.open(io.BytesIO(image_data))
    try:
        text = pytesseract.image_to_string(img, lang=lang)
        data = pytesseract.image_to_data(img, lang=lang, output_type=pytesseract.Output.DICT)
        confidences = [int(c) for c in data["conf"] if int(c) > 0]
        avg_conf = sum(confidences) / len(confidences) / 100 if confidences else 0.0
        return text.strip(), avg_conf
    except Exception as exc:
        logger.warning("OCR unavailable (%s), using empty text", exc)
        return "", 0.0


def ocr_pages(pages: list[bytes], max_pages: int | None = None) -> tuple[str, float]:
    if max_pages is not None and max_pages > 0:
        pages = pages[:max_pages]
    all_text = []
    confidences = []
    for page in pages:
        text, conf = ocr_image(page)
        all_text.append(text)
        confidences.append(conf)
    combined = "\n\n--- PAGE BREAK ---\n\n".join(all_text)
    avg = sum(confidences) / len(confidences) if confidences else 0.0
    return combined, avg
