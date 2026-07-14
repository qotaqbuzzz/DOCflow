import uuid

import boto3
from botocore.client import Config

from src.config import settings


class ObjectStorage:
    def __init__(self):
        self.client = boto3.client(
            "s3",
            endpoint_url=f"{'https' if settings.minio_secure else 'http'}://{settings.minio_endpoint}",
            aws_access_key_id=settings.minio_access_key,
            aws_secret_access_key=settings.minio_secret_key,
            config=Config(signature_version="s3v4"),
            region_name="us-east-1",
        )
        self.bucket = settings.minio_bucket
        self._ensure_bucket()

    def _ensure_bucket(self):
        try:
            self.client.head_bucket(Bucket=self.bucket)
        except Exception:
            self.client.create_bucket(Bucket=self.bucket)

    def upload(self, data: bytes, key: str, content_type: str) -> str:
        self.client.put_object(
            Bucket=self.bucket, Key=key, Body=data, ContentType=content_type,
        )
        return f"s3://{self.bucket}/{key}"

    def download(self, key: str) -> bytes:
        resp = self.client.get_object(Bucket=self.bucket, Key=key)
        return resp["Body"].read()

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



_instance = None


def get_storage():
    global _instance
    if _instance is None:
        if settings.dev_mode:
            from src.services.storage_local import LocalStorage
            _instance = LocalStorage(settings.local_storage_dir)
        else:
            _instance = ObjectStorage()
    return _instance


class _StorageProxy:
    def __getattr__(self, name):
        return getattr(get_storage(), name)


storage = _StorageProxy()
