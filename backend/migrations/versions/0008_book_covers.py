"""book covers move into the database

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-20 12:00:00
"""
from alembic import op
import sqlalchemy as sa


revision = '0008'
down_revision = '0007'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Covers saved on disk before this change are copied in the first time each one is viewed (see services/books.py).
    op.create_table('book_covers',
        sa.Column('book_id', sa.Integer(), nullable=False),
        sa.Column('content', sa.LargeBinary(), nullable=False),
        sa.ForeignKeyConstraint(['book_id'], ['books.id']),
        sa.PrimaryKeyConstraint('book_id'),
    )


def downgrade() -> None:
    op.drop_table('book_covers')
