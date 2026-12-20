"""uids for books, notes, bookmarks and a change log for sync

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-20 08:00:00
"""
import uuid

from alembic import op
import sqlalchemy as sa
import sqlmodel


revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None

TABLES = ("books", "notes", "bookmarks")


def upgrade() -> None:
    conn = op.get_bind()
    for t in TABLES:
        with op.batch_alter_table(t, schema=None) as batch_op:
            batch_op.add_column(sa.Column('uid', sqlmodel.sql.sqltypes.AutoString(length=36), nullable=True))
        ids = [r[0] for r in conn.execute(sa.text(f"SELECT id FROM {t}")).fetchall()]
        for i in ids:   # every existing row gets its own identity
            conn.execute(sa.text(f"UPDATE {t} SET uid = :u WHERE id = :i"), {"u": str(uuid.uuid4()), "i": i})
        with op.batch_alter_table(t, schema=None) as batch_op:
            batch_op.alter_column('uid', existing_type=sqlmodel.sql.sqltypes.AutoString(length=36), nullable=False)
            batch_op.create_index(batch_op.f(f'ix_{t}_uid'), ['uid'], unique=True)

    op.create_table('change_log',
        sa.Column('seq', sa.Integer(), nullable=False),
        sa.Column('entity', sqlmodel.sql.sqltypes.AutoString(length=20), nullable=False),
        sa.Column('uid', sqlmodel.sql.sqltypes.AutoString(length=36), nullable=False),
        sa.Column('op', sqlmodel.sql.sqltypes.AutoString(length=10), nullable=False),
        sa.Column('at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('seq'),
    )
    with op.batch_alter_table('change_log', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_change_log_entity'), ['entity'], unique=False)
        batch_op.create_index(batch_op.f('ix_change_log_uid'), ['uid'], unique=False)

    # Existing items were never logged: log them once so a new device can fetch everything.
    for entity, t in (("book", "books"), ("note", "notes"), ("bookmark", "bookmarks")):
        conn.execute(sa.text(
            f"INSERT INTO change_log (entity, uid, op, at) SELECT '{entity}', uid, 'upsert', CURRENT_TIMESTAMP FROM {t} ORDER BY id"))


def downgrade() -> None:
    op.drop_table('change_log')
    for t in TABLES:
        with op.batch_alter_table(t, schema=None) as batch_op:
            batch_op.drop_index(batch_op.f(f'ix_{t}_uid'))
            batch_op.drop_column('uid')
