"""Build real (tiny) PDFs in memory for tests. Test fixtures only; never committed as data."""
import pymupdf


def make_pdf(title: str | None = "Test Book", author: str | None = "Ada Lovelace", pages: int = 3,
             marker: str = "a", password: str | None = None) -> bytes:
    doc = pymupdf.open()
    for i in range(pages):
        page = doc.new_page()
        page.insert_text((72, 72), f"{marker} page {i + 1}", fontsize=24)
    meta = {}
    if title is not None:
        meta["title"] = title
    if author is not None:
        meta["author"] = author
    doc.set_metadata(meta)
    if password:
        return doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw=password + "o", user_pw=password)
    return doc.tobytes()
