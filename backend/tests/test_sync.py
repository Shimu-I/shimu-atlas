import uuid

FAR_FUTURE, FAR_PAST = "2999-01-01T00:00:00Z", "2000-01-01T00:00:00Z"


def uid() -> str:
    return str(uuid.uuid4())


def change(entity, item_uid, op="upsert", data=None, base_revision=0, base=None):
    return {"change_id": uid(), "entity": entity, "uid": item_uid, "op": op, "data": data,
            "base_revision": base_revision, "base": base}


def push(client, *changes):
    r = client.post("/api/sync/push", json={"changes": list(changes)})
    assert r.status_code == 200, r.text
    return r.json()["results"]


def pull(client, after=0):
    r = client.get(f"/api/sync/pull?after={after}")
    assert r.status_code == 200, r.text
    return r.json()


def find(client, entity, item_uid):
    for c in pull(client)["changes"]:
        if c["entity"] == entity and c["uid"] == item_uid:
            return c
    return None


def book(client, sha="e" * 64, pages=10):
    assert client.post("/api/books/register", data={"sha256": sha, "filename": "Some Book - Some Author.pdf",
                                                    "size_bytes": "9", "page_count": str(pages)}).status_code == 201
    return next(c["uid"] for c in pull(client)["changes"] if c["entity"] == "book")


def note_data(**over):
    return {"title": "T", "body": "hello", "tags": ["a"], "book_uid": None, "page": None,
            "created_at": FAR_PAST, "updated_at": FAR_PAST, "deleted_at": None, **over}


# ------------------------------------------------------------------ pull

def test_pull_returns_items_once_with_a_cursor(logged_in):
    bu = book(logged_in)
    n = uid()
    push(logged_in, change("note", n, data=note_data(book_uid=bu, page=3)))
    p = pull(logged_in)
    assert [c["entity"] for c in p["changes"]] == ["book", "note"]
    note = p["changes"][1]["data"]
    assert note["book_uid"] == bu and note["page"] == 3 and note["tags"] == ["a"] and note["revision"] == 1
    assert p["more"] is False
    assert pull(logged_in, after=p["cursor"]) == {"changes": [], "cursor": p["cursor"], "more": False}


def test_pull_collapses_many_edits_into_the_latest_state(logged_in):
    n = uid()
    push(logged_in, change("note", n, data=note_data(body="v1")))
    push(logged_in, change("note", n, data=note_data(body="v2"), base_revision=1))
    push(logged_in, change("note", n, data=note_data(body="v3"), base_revision=2))
    notes = [c for c in pull(logged_in)["changes"] if c["entity"] == "note"]
    assert len(notes) == 1 and notes[0]["data"]["body"] == "v3" and notes[0]["data"]["revision"] == 3


def test_pull_pages_through_with_limit(logged_in):
    for i in range(3):
        push(logged_in, change("note", uid(), data=note_data(body=str(i))))
    first = logged_in.get("/api/sync/pull?after=0&limit=2").json()
    assert first["more"] is True and len(first["changes"]) == 2
    rest = logged_in.get(f"/api/sync/pull?after={first['cursor']}&limit=2").json()
    assert len(rest["changes"]) == 1 and rest["more"] is False


def test_erased_items_arrive_as_deletes(logged_in):
    n = uid()
    push(logged_in, change("note", n, data=note_data()))
    push(logged_in, change("note", n, data=note_data(deleted_at=FAR_FUTURE), base_revision=1))
    push(logged_in, change("note", n, "delete"))
    c = find(logged_in, "note", n)
    assert c["op"] == "delete" and c["data"] is None


# ------------------------------------------------------------------ push: safety

def test_retrying_a_push_gives_the_same_answer_and_changes_nothing_twice(logged_in):
    c = change("note", uid(), data=note_data())
    first = push(logged_in, c)
    again = push(logged_in, c)
    assert first == again
    assert len([x for x in pull(logged_in)["changes"] if x["entity"] == "note"]) == 1


def test_bad_input_is_refused_cleanly(logged_in):
    assert logged_in.post("/api/sync/push", json={"changes": [{**change("note", "nope"), }]}).status_code == 422
    assert logged_in.post("/api/sync/push", json={"changes": [change("note", uid())] * 201}).status_code == 422
    assert logged_in.post("/api/sync/push", json={"changes": [{**change("note", uid()), "extra": 1}]}).status_code == 422


def test_a_rejected_change_changes_nothing_and_does_not_block_the_rest(logged_in):
    bad = change("note", uid(), data=note_data(body="x" * 100_001))
    good = change("note", uid(), data=note_data(body="ok"))
    r = push(logged_in, bad, good)
    assert r[0]["status"] == "rejected" and r[1]["status"] == "applied"
    assert len([x for x in pull(logged_in)["changes"] if x["entity"] == "note"]) == 1


def test_sync_requires_login(client):
    assert client.get("/api/sync/pull").status_code in (401, 403)
    assert client.post("/api/sync/push", json={"changes": []}).status_code in (401, 403)


# ------------------------------------------------------------------ notes

def test_note_edit_with_current_revision_is_applied(logged_in):
    n = uid()
    push(logged_in, change("note", n, data=note_data(body="one")))
    r = push(logged_in, change("note", n, data=note_data(body="two", tags=["b", "a"]), base_revision=1))[0]
    assert r["status"] == "applied" and r["revision"] == 2
    d = find(logged_in, "note", n)["data"]
    assert d["body"] == "two" and d["tags"] == ["a", "b"]


def test_both_devices_edited_pushed_edit_newer_keeps_old_text_as_copy(logged_in):
    n = uid()
    push(logged_in, change("note", n, data=note_data(body="start")))
    push(logged_in, change("note", n, data=note_data(body="laptop edit"), base_revision=1))     # device A syncs first
    r = push(logged_in, change("note", n, data=note_data(body="phone edit", updated_at=FAR_FUTURE), base_revision=1))[0]
    assert r["status"] == "conflict" and r["resolution"] == "pushed_won"
    assert find(logged_in, "note", n)["data"]["body"] == "phone edit"
    copy = find(logged_in, "note", r["copy_uid"])["data"]
    assert copy["body"] == "laptop edit" and copy["title"].startswith("Conflict copy")


def test_both_devices_edited_server_newer_keeps_pushed_text_as_copy(logged_in):
    n = uid()
    push(logged_in, change("note", n, data=note_data(body="start")))
    push(logged_in, change("note", n, data=note_data(body="laptop edit"), base_revision=1))
    r = push(logged_in, change("note", n, data=note_data(body="old phone edit", updated_at=FAR_PAST), base_revision=1))[0]
    assert r["resolution"] == "server_won"
    assert find(logged_in, "note", n)["data"]["body"] == "laptop edit"
    assert find(logged_in, "note", r["copy_uid"])["data"]["body"] == "old phone edit"


def test_identical_stale_edit_is_not_a_conflict(logged_in):
    n = uid()
    push(logged_in, change("note", n, data=note_data(body="start")))
    push(logged_in, change("note", n, data=note_data(body="same"), base_revision=1))
    r = push(logged_in, change("note", n, data=note_data(body="same"), base_revision=1))[0]
    assert r["status"] == "applied"
    assert len([c for c in pull(logged_in)["changes"] if c["entity"] == "note"]) == 1


def test_edit_beats_trash_in_both_directions(logged_in):
    n = uid()
    push(logged_in, change("note", n, data=note_data(body="start")))
    push(logged_in, change("note", n, data=note_data(body="edited elsewhere"), base_revision=1))
    r = push(logged_in, change("note", n, data=note_data(body="start", deleted_at=FAR_FUTURE), base_revision=1))[0]
    assert r["resolution"] == "kept_server"
    assert find(logged_in, "note", n)["data"]["deleted_at"] is None

    m = uid()
    push(logged_in, change("note", m, data=note_data(body="start")))
    push(logged_in, change("note", m, data=note_data(body="start", deleted_at=FAR_FUTURE), base_revision=1))   # trashed on A
    r = push(logged_in, change("note", m, data=note_data(body="B typed more", updated_at=FAR_FUTURE), base_revision=1))[0]
    assert r["resolution"] == "restored"
    d = find(logged_in, "note", m)["data"]
    assert d["deleted_at"] is None and d["body"] == "B typed more"


def test_erase_only_removes_a_trashed_note(logged_in):
    n = uid()
    push(logged_in, change("note", n, data=note_data()))
    r = push(logged_in, change("note", n, "delete"))[0]
    assert r["resolution"] == "kept_server" and find(logged_in, "note", n)["op"] == "upsert"
    push(logged_in, change("note", n, data=note_data(deleted_at=FAR_FUTURE), base_revision=1))
    assert push(logged_in, change("note", n, "delete"))[0]["status"] == "applied"
    assert find(logged_in, "note", n)["op"] == "delete"
    assert push(logged_in, change("note", uid(), "delete"))[0]["status"] == "applied"   # unknown note: nothing to do


def test_note_about_a_missing_book_keeps_its_title_and_page_context(logged_in):
    r = push(logged_in, change("note", uid(), data=note_data(book_uid=uid(), book_title="Gone Book", page=4)))[0]
    assert r["status"] == "applied"
    d = [c for c in pull(logged_in)["changes"] if c["entity"] == "note"][0]["data"]
    assert d["book_uid"] is None and d["book_title"] == "Gone Book" and d["page"] == 4


def test_note_page_past_the_end_is_refused(logged_in):
    bu = book(logged_in, pages=5)
    r = push(logged_in, change("note", uid(), data=note_data(book_uid=bu, page=6)))[0]
    assert r["status"] == "rejected"


def test_synced_notes_are_the_same_notes_the_normal_api_shows(logged_in):
    push(logged_in, change("note", uid(), data=note_data(title="From phone", body="written offline")))
    items = logged_in.get("/api/notes").json()["items"]
    assert [n["title"] for n in items] == ["From phone"]


# ------------------------------------------------------------------ bookmarks

def test_bookmark_add_twin_and_delete(logged_in):
    bu = book(logged_in)
    a, b = uid(), uid()
    assert push(logged_in, change("bookmark", a, data={"book_uid": bu, "page": 2, "label": "x"}))[0]["status"] == "applied"
    r = push(logged_in, change("bookmark", b, data={"book_uid": bu, "page": 2}))[0]
    assert r["alias_of"] == a
    assert find(logged_in, "bookmark", b) is None
    assert push(logged_in, change("bookmark", a, "delete"))[0]["status"] == "applied"
    assert find(logged_in, "bookmark", a)["op"] == "delete"


def test_a_delete_beats_an_older_add_of_the_same_bookmark(logged_in):
    bu = book(logged_in)
    a = uid()
    push(logged_in, change("bookmark", a, data={"book_uid": bu, "page": 2}))
    push(logged_in, change("bookmark", a, "delete"))
    r = push(logged_in, change("bookmark", a, data={"book_uid": bu, "page": 2}))[0]   # the other device still had it
    assert r["ignored"] == "deleted" and find(logged_in, "bookmark", a)["op"] == "delete"


def test_bookmark_problems_are_refused(logged_in):
    bu = book(logged_in, pages=5)
    assert push(logged_in, change("bookmark", uid(), data={"book_uid": uid(), "page": 1}))[0]["status"] == "rejected"
    assert push(logged_in, change("bookmark", uid(), data={"book_uid": bu, "page": 9}))[0]["status"] == "rejected"


# ------------------------------------------------------------------ books

def test_book_fields_merge_one_by_one(logged_in):
    bu = book(logged_in)
    cur = find(logged_in, "book", bu)["data"]
    base = {"title": cur["title"], "rating": None, "review": None}
    # device A rates the book; device B (same starting point) writes a review and renames it
    assert push(logged_in, change("book", bu, data={"rating": 5}, base=base))[0]["status"] == "applied"
    r = push(logged_in, change("book", bu, data={"review": "great", "title": "Renamed"}, base=base))[0]
    assert r["status"] == "applied"
    d = find(logged_in, "book", bu)["data"]
    assert d["rating"] == 5 and d["review"] == "great" and d["title"] == "Renamed"


def test_book_field_changed_on_both_sides_keeps_the_first_and_says_so(logged_in):
    bu = book(logged_in)
    base = {"rating": None}
    push(logged_in, change("book", bu, data={"rating": 5}, base=base))
    r = push(logged_in, change("book", bu, data={"rating": 2}, base=base))[0]
    assert r["status"] == "conflict" and r["kept_server"] == {"rating": 5}
    assert find(logged_in, "book", bu)["data"]["rating"] == 5


def test_book_edits_follow_the_same_rules_as_the_edit_page(logged_in):
    bu = book(logged_in)
    assert push(logged_in, change("book", bu, data={"rating": 9}))[0]["status"] == "rejected"
    assert push(logged_in, change("book", bu, data={"title": None}))[0]["status"] == "rejected"
    assert push(logged_in, change("book", uid(), data={"rating": 3}))[0]["status"] == "rejected"
    assert push(logged_in, change("book", bu, "delete"))[0]["status"] == "rejected"
    assert push(logged_in, change("book", bu, data={"authors": ["A One"], "category": "ML", "reading_status": "paused"}))[0]["status"] == "applied"
    d = find(logged_in, "book", bu)["data"]
    assert d["authors"] == ["A One"] and d["category"] == "ML" and d["reading_status"] == "paused"
    assert d["pdf"]["on_server"] is False and d["pdf"]["page_count"] == 10
