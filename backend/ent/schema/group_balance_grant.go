package schema

import (
	"time"

	"entgo.io/ent"
	"entgo.io/ent/dialect"
	"entgo.io/ent/dialect/entsql"
	"entgo.io/ent/schema"
	"entgo.io/ent/schema/field"
	"entgo.io/ent/schema/index"
)

// GroupBalanceGrant holds the schema definition for the GroupBalanceGrant entity.
//
// 每次核销一枚 group_balance 兑换码新增一笔记录：发放金额、剩余金额、在途预留
// 金额与可空到期时间。记录不随分组软删除或兑换码硬删除消失，以便对账；
// source_redeem_code_id 故意不建外键。
type GroupBalanceGrant struct {
	ent.Schema
}

func (GroupBalanceGrant) Annotations() []schema.Annotation {
	return []schema.Annotation{
		entsql.Annotation{Table: "group_balance_grants"},
	}
}

func (GroupBalanceGrant) Fields() []ent.Field {
	return []ent.Field{
		field.Int64("user_id"),
		field.Int64("group_id"),
		field.Int64("source_redeem_code_id").
			Optional().
			Nillable(),
		field.String("source_code").
			MaxLen(32).
			Default(""),
		field.Float("amount").
			SchemaType(map[string]string{dialect.Postgres: "decimal(20,8)"}),
		field.Float("remaining").
			SchemaType(map[string]string{dialect.Postgres: "decimal(20,8)"}),
		field.Float("reserved").
			SchemaType(map[string]string{dialect.Postgres: "decimal(20,8)"}).
			Default(0),
		field.Time("expires_at").
			Optional().
			Nillable().
			SchemaType(map[string]string{dialect.Postgres: "timestamptz"}),
		field.Time("created_at").
			Immutable().
			Default(time.Now).
			SchemaType(map[string]string{dialect.Postgres: "timestamptz"}),
		field.Time("updated_at").
			Default(time.Now).
			UpdateDefault(time.Now).
			SchemaType(map[string]string{dialect.Postgres: "timestamptz"}),
	}
}

func (GroupBalanceGrant) Indexes() []ent.Index {
	return []ent.Index{
		index.Fields("source_redeem_code_id").
			Unique().
			StorageKey("idx_group_balance_grants_source_redeem_code").
			Annotations(entsql.IndexWhere("source_redeem_code_id IS NOT NULL")),
		index.Fields("user_id", "group_id", "expires_at").
			StorageKey("idx_group_balance_grants_user_group_expiry"),
	}
}
