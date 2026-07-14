"""KZ SME Document Workflow UI — Review queue + Database browser."""
import json
import subprocess

import httpx
import pandas as pd
import streamlit as st

st.set_page_config(page_title="KZ SME Document Workflow", layout="wide")

API_URL = st.sidebar.text_input("API URL", "http://127.0.0.1:8000")
st.sidebar.caption("Database file: `data/dev.db`")


@st.cache_data(ttl=5)
def fetch_json(url: str):
    resp = httpx.get(url, timeout=10)
    resp.raise_for_status()
    return resp.json()




def _link_column(label: str = "Open file"):
    return st.column_config.LinkColumn(label, display_text="Open")


def _table_with_file_link(rows: list, columns: list | None = None, file_url_key: str = "file_url"):
    if not rows:
        return
    df = pd.DataFrame(rows)
    if columns:
        cols = [c for c in columns if c in df.columns]
        extra = [c for c in df.columns if c not in cols and c not in ("local_path", "document_id", "mime_type")]
        df = df[cols + extra]
    col_config = {}
    if file_url_key in df.columns:
        col_config[file_url_key] = _link_column("Open file")
    st.dataframe(df, use_container_width=True, hide_index=True, column_config=col_config)


def _file_actions(row: dict, api_url: str):
    file_url = row.get("file_url") or (
        f"{api_url}/api/v1/documents/{row['document_id']}/file" if row.get("document_id") else None
    )
    c1, c2 = st.columns(2)
    with c1:
        if file_url:
            st.link_button("Open file", file_url, use_container_width=True)
        else:
            st.caption("No file link available")
    with c2:
        local_path = row.get("local_path")
        if local_path and st.button("Open in Finder", key=f"finder_{row.get('id', local_path)}"):
            subprocess.run(["open", local_path], check=False)
    if row.get("filename"):
        st.caption(f"Source: `{row['filename']}`" + (f" · {row.get('page_count', '?')} pages" if row.get("page_count") else ""))
    if local_path := row.get("local_path"):
        st.code(local_path, language=None)


def submit_review(api_url: str, doc_id: str, action: dict):
    resp = httpx.post(f"{api_url}/api/v1/review/{doc_id}", json=action, timeout=10)
    resp.raise_for_status()
    return resp.json()






def render_completeness(completeness: dict | None):
    if not completeness:
        return
    st.subheader("Extraction Completeness")
    req = completeness.get("required_present", 0)
    req_t = completeness.get("required_total", 0)
    rec = completeness.get("recommended_present", 0)
    rec_t = completeness.get("recommended_total", 0)
    st.progress(completeness.get("score_pct", 0) / 100.0, text=f"Overall {completeness.get('score_pct', 0)}%")
    c1, c2 = st.columns(2)
    c1.metric("Required fields", f"{req}/{req_t}")
    c2.metric("Recommended fields", f"{rec}/{rec_t}")
    cols = st.columns(5)
    section_labels = ["admin", "parties", "financial", "lifecycle", "legal_compliance"]
    by_sec = completeness.get("present_by_section") or {}
    for i, sid in enumerate(section_labels):
        sec = by_sec.get(sid, {})
        if sec:
            ok = sec.get("present", 0) == sec.get("total", 0) and sec.get("total", 0) > 0
            cols[i].write(f"{'✅' if ok else '⚠️'} {sec.get('title', sid)[:12]}")
            cols[i].caption(f"{sec.get('present', 0)}/{sec.get('total', 0)}")
    missing = completeness.get("missing_required") or []
    if missing:
        st.error("Missing required fields:")
        for m in missing:
            st.write(f"- **{m.get('section_title', m.get('section'))}**: {m.get('label')} (`{m.get('path')}`)")
    missing_rec = completeness.get("missing_recommended") or []
    if missing_rec:
        with st.expander(f"Missing recommended ({len(missing_rec)})"):
            for m in missing_rec:
                st.write(f"- {m.get('label')} (`{m.get('path')}`)")


def render_party_completeness(party_reports: list | None):
    if not party_reports:
        return
    st.subheader("Counterparty Requisites Completeness")
    for pr in party_reports:
        label = pr.get("legal_name") or pr.get("role") or "party"
        st.progress(pr.get("score_pct", 0) / 100.0, text=f"{label} ({pr.get('role', '')}) — {pr.get('score_pct', 0)}%")
        missing = pr.get("missing_required") or []
        if missing:
            st.caption("Missing required: " + ", ".join(m["label"] for m in missing[:5]))


def render_counterparty_sections(profile: dict):
    sections = [
        ("identity", "Identity"),
        ("tax_registration", "Tax & Registration"),
        ("contacts", "Contacts"),
        ("address", "Address"),
        ("banking", "Banking"),
        ("commercial", "Commercial"),
    ]
    fj = profile.get("fields_json") or {}
    for key, title in sections:
        data = fj.get(key) or {k: profile.get(k) for k in ()}
        if key == "identity" and not data:
            data = {k: profile.get(k) for k in ("legal_name", "short_name", "entity_type", "country") if profile.get(k)}
        if key == "tax_registration" and not data:
            data = {k: profile.get(k) for k in ("bin", "iin", "rnn") if profile.get(k)}
        if key == "banking" and not data:
            data = {k: profile.get(k) for k in ("bank_name", "bank_account", "swift") if profile.get(k)}
        if data:
            with st.expander(title, expanded=key in ("identity", "tax_registration")):
                st.json(data)


def render_extraction_datasets():
    st.header("Extraction Datasets")
    st.caption("Catalog of necessary fields per document category")
    try:
        datasets = fetch_json(f"{API_URL}/api/v1/datasets")
    except Exception as e:
        st.error(f"Cannot reach API: {e}")
        return
    if not datasets:
        st.info("No extraction datasets defined yet.")
        return
    for ds in datasets:
        with st.expander(f"{ds['title']} ({ds['dataset_id']}) — v{ds.get('version', 1)}", expanded=True):
            st.write(f"**Category:** {ds.get('category')} · **Sections:** {ds.get('section_count')} · **Fields:** {ds.get('field_count')}")
            detail = fetch_json(f"{API_URL}/api/v1/datasets/{ds['dataset_id']}")
            for section in detail.get("sections", []):
                st.markdown(f"**{section.get('title')}** (`{section.get('id')}`)")
                rows = []
                for f in section.get("fields", []):
                    rows.append({
                        "label": f.get("label"),
                        "path": f.get("path"),
                        "priority": f.get("priority"),
                        "type": f.get("type"),
                        "db_target": f.get("db_target", ""),
                    })
                if rows:
                    st.dataframe(pd.DataFrame(rows), hide_index=True, use_container_width=True)


def render_legal_sections(detail: dict):
    """Display contract data in 5 standard sections."""
    admin = detail.get("admin") or {}
    financial = detail.get("financial") or {}
    lifecycle = detail.get("lifecycle") or {}
    compliance = detail.get("legal_compliance") or {}

    with st.expander("1. Administrative & Identification", expanded=True):
        st.json({
            "contract_title": admin.get("contract_title") or detail.get("contract_number"),
            "document_type": admin.get("document_type"),
            "contract_id": admin.get("contract_id") or detail.get("contract_number"),
            "effective_date": admin.get("effective_date") or detail.get("valid_from"),
            "signing_date": admin.get("signing_date") or detail.get("contract_date"),
        })

    with st.expander("2. Parties & Entities", expanded=True):
        if detail.get("parties"):
            st.dataframe(pd.DataFrame(detail["parties"]), hide_index=True)
            for party in detail["parties"]:
                cp_id = party.get("counterparty_id")
                name = party.get("legal_name") or party.get("name") or party.get("role")
                if cp_id:
                    st.caption(f"**{name}** → counterparty `{cp_id[:8]}…` (see Counterparties tab)")
        else:
            st.caption("No parties extracted.")

    with st.expander("3. Financial & Commercial Terms", expanded=True):
        st.json({
            "total_contract_value": financial.get("total_contract_value") or detail.get("total_amount"),
            "currency": financial.get("currency") or detail.get("currency"),
            "incoterms": financial.get("incoterms") or detail.get("incoterms"),
            "payment_terms_text": financial.get("payment_terms_text"),
            "payment_deadline_days": financial.get("payment_deadline_days"),
            "payment_triggers": financial.get("payment_triggers"),
            "bank_details": financial.get("bank_details"),
            "price_adjustment_clause": financial.get("price_adjustment_clause"),
        })
        if detail.get("payment_terms"):
            st.dataframe(pd.DataFrame(detail["payment_terms"]), hide_index=True)

    with st.expander("4. Lifecycle & Performance Dates", expanded=True):
        st.json({
            "expiration_date": lifecycle.get("expiration_date") or detail.get("valid_until"),
            "renewal_terms": lifecycle.get("renewal_terms"),
            "auto_renewal": lifecycle.get("auto_renewal"),
            "notice_period_days": lifecycle.get("notice_period_days"),
            "termination_notice_text": lifecycle.get("termination_notice_text"),
        })
        if detail.get("deadlines"):
            st.dataframe(pd.DataFrame(detail["deadlines"]), hide_index=True)

    with st.expander("5. Legal, Risk & Compliance", expanded=True):
        st.json(compliance if compliance else {
            k: v for cond in (detail.get("conditions") or [])
            for k, v in [(cond.get("condition_type"), cond.get("text") or cond.get("value"))]
        })

    if detail.get("lines"):
        st.subheader("Commodity Lines")
        st.dataframe(pd.DataFrame(detail["lines"]), hide_index=True)


def render_database():
    st.header("Database")
    try:
        summary = fetch_json(f"{API_URL}/api/v1/data/summary")
    except Exception as e:
        st.error(f"Cannot reach API at {API_URL}: {e}")
        st.info("Start the API: `./scripts/start_dev.sh`")
        return

    st.caption(f"Backend: **{summary['database']}** · file: `data/dev.db`")

    c1, c2, c3, c4, c5, c6, c7 = st.columns(7)
    c1.metric("Tenants", summary["tenants"])
    c2.metric("Documents", summary["documents"])
    c3.metric("Extractions", summary["extractions"])
    c4.metric("Counterparties", summary.get("counterparties", 0))
    c5.metric("Accounting", summary["records"]["accounting"])
    c6.metric("Legal", summary["records"]["legal"])
    c7.metric("Bank", summary["records"]["bank"])

    tabs = st.tabs(["Documents", "Extractions", "Counterparties", "Accounting", "Legal", "Bank", "HR"])

    with tabs[0]:
        docs = fetch_json(f"{API_URL}/api/v1/data/documents")
        if docs:
            _table_with_file_link(
                docs,
                columns=["filename", "category", "status", "page_count", "mime_type", "confidence", "created_at", "file_url"],
            )
        else:
            st.info("No documents yet. Drop files into `data/inbox/`.")

    with tabs[1]:
        exts = fetch_json(f"{API_URL}/api/v1/data/extractions")
        if exts:
            for e in exts:
                label = f"{e['category']} | approved={e['is_approved']} | {e['document_id'][:8]}…"
                with st.expander(label):
                    st.json(e["fields_json"])
                    if e.get("validation_errors"):
                        st.warning(e["validation_errors"])
        else:
            st.info("No extractions yet.")


    with tabs[2]:
        try:
            cps = fetch_json(f"{API_URL}/api/v1/counterparties")
        except Exception as e:
            st.error(str(e))
            cps = []
        if not cps:
            st.info("No counterparties yet. Approve legal, accounting, or bank documents to populate.")
            if st.button("Backfill from existing records"):
                resp = httpx.post(f"{API_URL}/api/v1/counterparties/backfill", timeout=30)
                resp.raise_for_status()
                st.cache_data.clear()
                st.rerun()
        else:
            st.dataframe(
                pd.DataFrame(cps),
                use_container_width=True,
                hide_index=True,
                column_config={"id": st.column_config.TextColumn("ID", width="small")},
            )
            cp_by_id = {c["id"]: c for c in cps}
            sel_id = st.selectbox(
                "View counterparty details",
                options=list(cp_by_id.keys()),
                format_func=lambda cid: f"{cp_by_id[cid].get('legal_name') or '—'} ({cp_by_id[cid].get('bin') or 'no BIN'})",
            )
            if sel_id:
                detail = fetch_json(f"{API_URL}/api/v1/counterparties/{sel_id}")
                st.metric("Sources", len(detail.get("sources") or []))
                st.metric("Linked contracts", len(detail.get("linked_contracts") or []))
                render_counterparty_sections(detail)
                if detail.get("linked_contracts"):
                    st.subheader("Linked Contracts")
                    st.dataframe(pd.DataFrame(detail["linked_contracts"]), hide_index=True)

    with tabs[3]:
        rows = fetch_json(f"{API_URL}/api/v1/data/records/accounting")
        if rows:
            st.dataframe(pd.DataFrame(rows), use_container_width=True, hide_index=True)
        else:
            st.info("No accounting records yet.")

    with tabs[4]:
        contracts = fetch_json(f"{API_URL}/api/v1/data/legal/contracts")
        if not contracts:
            st.info("No legal trade contracts yet.")
        else:
            _table_with_file_link(
                contracts,
                columns=[
                    "contract_number", "contract_date", "operation_type", "tender_number",
                    "seller", "buyer", "commodity_group", "total_amount", "currency",
                    "incoterms", "line_count", "valid_until", "status", "filename", "page_count", "file_url",
                ],
            )
            sel = st.selectbox(
                "View contract details",
                contracts,
                format_func=lambda c: f"{c.get('contract_number') or c['id'][:8]} — {c.get('seller') or ''} → {c.get('buyer') or ''}",
            )
            if sel:
                detail = fetch_json(f"{API_URL}/api/v1/data/legal/contracts/{sel['id']}")
                c1, c2, c3, c4 = st.columns(4)
                c1.metric("Operation", detail.get("operation_type") or "—")
                c2.metric("Total", f"{detail.get('total_amount') or '—'} {detail.get('currency', '')}")
                c3.metric("Tender", detail.get("tender_number") or "—")
                c4.metric("Lines", detail.get("line_count") or len(detail.get("lines") or []))
                _file_actions({**detail, "id": detail["id"]}, API_URL)
                if detail.get("completeness"):
                    render_completeness(detail["completeness"])
                render_legal_sections(detail)

    for tab, cat in zip(tabs[5:], ["bank", "hr"]):
        with tab:
            rows = fetch_json(f"{API_URL}/api/v1/data/records/{cat}")
            if rows:
                st.dataframe(pd.DataFrame(rows), use_container_width=True, hide_index=True)
            else:
                st.info(f"No {cat} records yet.")


def render_review_queue():
    st.header("Review Queue")
    tenant_id = st.sidebar.text_input("Filter by Tenant ID (optional)", "")

    try:
        params = {"tenant_id": tenant_id} if tenant_id else {}
        resp = httpx.get(f"{API_URL}/api/v1/review/queue", params=params, timeout=10)
        resp.raise_for_status()
        queue = resp.json()
    except Exception as e:
        st.error(f"Cannot connect to API: {e}")
        return

    if not queue:
        st.info("No documents pending review. Switch to **Database** to see loaded records.")
        return

    st.sidebar.metric("Pending Review", len(queue))
    selected_idx = st.sidebar.selectbox(
        "Select document",
        range(len(queue)),
        format_func=lambda i: f"{queue[i]['document']['filename']} ({queue[i]['document']['category']})",
    )
    item = queue[selected_idx]
    doc, extraction = item["document"], item["extraction"]
    col_doc, col_fields = st.columns(2)
    with col_doc:
        st.subheader("Document")
        st.write(f"**Filename:** {doc['filename']}")
        st.write(f"**Category:** {doc.get('category', 'unknown')}")
        st.write(f"**Status:** {doc['status']}")
        if extraction.get("ocr_text"):
            with st.expander("OCR Text"):
                st.text(extraction["ocr_text"][:3000])
    completeness = item.get("completeness")
    if completeness:
        render_completeness(completeness)
    party_completeness = item.get("party_completeness")
    if party_completeness:
        render_party_completeness(party_completeness)
    with col_fields:
        st.subheader("Extracted Fields")
        fields = extraction.get("fields_json", {})
        if doc.get("category") == "legal" and any(fields.get(k) for k in ("admin", "parties", "financial")):
            render_legal_sections(fields)
            edited = fields
        else:
            edited = {k: st.text_input(k, str(v) if v is not None else "") for k, v in fields.items() if not k.startswith("_")}
        if st.button("Approve", type="primary"):
            submit_review(API_URL, doc["id"], {"action": "approve", "actor": "reviewer", "fields_json": edited})
            st.cache_data.clear()
            st.rerun()


st.title("KZ SME Document Workflow")
page = st.radio("Go to", ["Database", "Review Queue", "Extraction Datasets"], horizontal=True, label_visibility="collapsed")
if page == "Database":
    render_database()
elif page == "Review Queue":
    render_review_queue()
else:
    render_extraction_datasets()
