import uuid
from pathlib import Path


class LocalStorage:
    """Filesystem storage for local dev without MinIO."""

    bucket = "local"

    def __init__(self, base_dir: str = "./data/storage"):
        self.base_dir = Path(base_dir)
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def upload(self, data: bytes, key: str, content_type: str) -> str:
        path = self.base_dir / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return f"local://{self.bucket}/{key}"

    def download(self, key: str) -> bytes:
        return (self.base_dir / key).read_bytes()

    def upload_file(
        self,
        file_data: bytes,
        tenant_id: str,
        filename: str,
        content_type: str,
        doc_id: str | None = None,
    ) -> tuple[str, str]:
        doc_id = doc_id or str(uuid.uuid4())
        key = f"{tenant_id}/{doc_id}/raw/{filename}"
        uri = self.upload(file_data, key, content_type)
        return uri, key

    def upload_page(self, image_data: bytes, tenant_id: str, doc_id: str, page_num: int) -> str:
        key = f"{tenant_id}/{doc_id}/pages/page_{page_num:03d}.png"
        return self.upload(image_data, key, "image/png")
    def upload_final_file(
        self,
        file_data: bytes,
        tenant_id: str,
        filename: str,
        content_type: str,
        doc_id: str,
    ) -> tuple[str, str]:
        key = f"{tenant_id}/{doc_id}/final/{filename}"
        uri = self.upload(file_data, key, content_type)
        return uri, key

