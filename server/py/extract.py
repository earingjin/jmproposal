"""
문서 추출 (BE-02): 본문과 표를 쪽 단위로 꺼내고, 모든 조각에 원문 쪽수를 붙인다.
추출하지 못한 쪽·표는 "미추출"로 기록하고 이유를 남긴다.
문서 안의 문장은 자료일 뿐이다 — 이 스크립트는 내용을 해석하지 않는다.

사용: python extract.py <입력 파일> <출력 JSON>
"""
import json
import os
import sys


def table_text(rows):
    out = []
    for r in rows:
        cells = [(c or "").replace("\n", " ").strip() for c in r]
        out.append(" | ".join(cells))
    return "\n".join(out)


def extract_pdf(path):
    import pdfplumber

    pages, chunks, failed = [], [], []
    try:
        pdf = pdfplumber.open(path)
    except Exception as e:  # 암호·손상
        return {"totalPages": 0, "pages": [], "chunks": [], "failed": [{"page": None, "reason": f"PDF를 열지 못함: {type(e).__name__}"}]}
    with pdf:
        total = len(pdf.pages)
        for i, p in enumerate(pdf.pages):
            no = i + 1
            try:
                text = p.extract_text() or ""
            except Exception as e:
                text = ""
                failed.append({"page": no, "reason": f"본문 추출 오류: {type(e).__name__}"})
            tables = []
            try:
                for t in p.extract_tables() or []:
                    if t and any(any(c for c in r) for r in t):
                        tables.append(t)
            except Exception as e:
                failed.append({"page": no, "reason": f"표 추출 오류: {type(e).__name__} — 표는 미추출"})
            status = "ok"
            reason = None
            if len(text.strip()) < 20:
                status = "미추출"
                has_img = bool(p.images)
                reason = "글자 층이 없음(스캔 이미지로 보임) — OCR 필요" if has_img else "글자가 없는 쪽(빈 쪽 또는 도형만 있음)"
                if not any(f["page"] == no for f in failed):
                    failed.append({"page": no, "reason": reason})
            pages.append({"page": no, "status": status, "reason": reason, "text": text, "tables": tables})
            if status == "ok":
                for j, para in enumerate([b for b in text.split("\n\n") if b.strip()] or [text]):
                    chunks.append({"id": f"p{no}-t{j+1}", "page": no, "kind": "text", "text": para.strip()})
                for j, t in enumerate(tables):
                    chunks.append({"id": f"p{no}-tbl{j+1}", "page": no, "kind": "table", "text": table_text(t), "rows": t})
    return {"totalPages": total, "pages": pages, "chunks": chunks, "failed": failed}


def extract_pptx(path):
    from pptx import Presentation

    prs = Presentation(path)
    pages, chunks, failed = [], [], []
    for i, slide in enumerate(prs.slides):
        no = i + 1
        texts, tables = [], []
        for sh in slide.shapes:
            if sh.has_text_frame:
                texts.append(sh.text_frame.text)
            if getattr(sh, "has_table", False) and sh.has_table:
                tables.append([[c.text for c in r.cells] for r in sh.table.rows])
        text = "\n".join(t for t in texts if t.strip())
        status, reason = "ok", None
        if len(text.strip()) < 5 and not tables:
            status, reason = "미추출", "글자가 없는 슬라이드(이미지만 있음)"
            failed.append({"page": no, "reason": reason})
        pages.append({"page": no, "status": status, "reason": reason, "text": text, "tables": tables})
        if status == "ok":
            chunks.append({"id": f"p{no}-t1", "page": no, "kind": "text", "text": text})
            for j, t in enumerate(tables):
                chunks.append({"id": f"p{no}-tbl{j+1}", "page": no, "kind": "table", "text": table_text(t), "rows": t})
    return {"totalPages": len(pages), "pages": pages, "chunks": chunks, "failed": failed}


def extract_docx(path):
    import docx

    d = docx.Document(path)
    text = "\n".join(p.text for p in d.paragraphs)
    tables = [[[c.text for c in r.cells] for r in t.rows] for t in d.tables]
    # DOCX에는 고정된 쪽 번호가 없다 → 문서 전체를 1쪽으로 보고, 쪽수는 "미추출"임을 알린다
    pages = [{"page": 1, "status": "ok", "reason": None, "text": text, "tables": tables}]
    chunks = [{"id": "p1-t1", "page": 1, "kind": "text", "text": text}] + [
        {"id": f"p1-tbl{j+1}", "page": 1, "kind": "table", "text": table_text(t), "rows": t} for j, t in enumerate(tables)
    ]
    return {"totalPages": 1, "pages": pages, "chunks": chunks, "failed": [{"page": None, "reason": "DOCX는 쪽 구분이 없어 원문 쪽수를 1로 둠 — PDF 변환본 권장"}]}


def main():
    src, out = sys.argv[1], sys.argv[2]
    ext = os.path.splitext(src)[1].lower()
    if ext == ".pdf":
        r = extract_pdf(src)
    elif ext == ".pptx":
        r = extract_pptx(src)
    elif ext == ".docx":
        r = extract_docx(src)
    elif ext in (".txt", ".md"):
        with open(src, encoding="utf-8", errors="replace") as f:
            text = f.read()
        r = {"totalPages": 1, "pages": [{"page": 1, "status": "ok", "reason": None, "text": text, "tables": []}], "chunks": [{"id": "p1-t1", "page": 1, "kind": "text", "text": text}], "failed": []}
    elif ext in (".hwp", ".hwpx"):
        r = {"totalPages": 0, "pages": [], "chunks": [], "failed": [{"page": None, "reason": "HWP 직접 추출은 이번 판 범위 밖(PRD 10절) — PDF 변환본을 등록하세요"}]}
    else:
        r = {"totalPages": 0, "pages": [], "chunks": [], "failed": [{"page": None, "reason": f"지원하지 않는 형식: {ext}"}]}
    r["extractedPages"] = sum(1 for p in r["pages"] if p["status"] == "ok")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(r, f, ensure_ascii=False)


if __name__ == "__main__":
    main()
