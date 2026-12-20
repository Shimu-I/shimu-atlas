"""applied changes (makes sync pushes safe to retry)

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-20 09:00:00
"""
from alembic import op
import sqlalchemy as sa
import sqlmodel


revision = '0007'
down_revision = '0006'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('applied_changes',
        sa.Column('change_id', sqlmodel.sql.sqltypes.AutoString(length=36), nullable=False),
        sa.Column('result', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('change_id'),
    )


def downgrade() -> None:
    op.drop_table('applied_changes')
