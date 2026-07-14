from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    dev_mode: bool = True
    database_url: str = "sqlite:///./data/dev.db"
    redis_url: str = "redis://localhost:6379/0"
    minio_endpoint: str = "localhost:9000"
    minio_access_key: str = "minioadmin"
    minio_secret_key: str = "minioadmin"
    minio_bucket: str = "documents"
    minio_secure: bool = False
    local_storage_dir: str = "./data/storage"
    inbox_dir: str = "./data/inbox"
    inbox_poll_interval: int = 5
    inbox_auto_watch: bool = True
    default_tenant_bin: str = "123456789012"
    llm_api_url: str = "http://localhost:11434/v1"
    llm_api_key: str = ""
    llm_model: str = "llama3.2"
    allow_cloud_llm: bool = False
    tesseract_lang: str = "kaz+rus+eng"
    classifier_confidence_threshold: float = 0.6
    llm_timeout_seconds: float = 5.0
    llm_agent_timeout_seconds: float = 45.0
    ocr_max_pages: int = 3
    extraction_mode: str = "hybrid"  # rules | llm | hybrid
    use_llm_extraction: bool = True
    llm_gap_threshold_pct: float = 80.0
    llm_max_input_chars: int = 32000
    schemas_dir: str = "docs/schemas"
    onlyoffice_enabled: bool = False
    # Browser loads Docs API from this URL (e.g. http://localhost:8080)
    onlyoffice_document_server_url: str = "http://localhost:8080"
    # Base URL OnlyOffice uses to download files & callbacks (must be reachable from Document Server)
    onlyoffice_public_api_base: str = "http://host.docker.internal:8000/api/v1"
    onlyoffice_jwt_secret: str = ""
    jwt_secret: str = "dev-change-me-in-production"
    jwt_expire_hours: int = 24
    default_admin_password: str = "admin123"
    allow_public_registration: bool = True


settings = Settings()
