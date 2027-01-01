//go:build unit || !integration

package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"testing"
	"time"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"github.com/DATA-DOG/go-sqlmock"
	dbent "github.com/LuckyKuang/sub2api-plus/ent"
	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
)

func newGroupBalanceTestEntClient(db *sql.DB) *dbent.Client {
	return dbent.NewClient(dbent.Driver(entsql.OpenDB(dialect.Postgres, db)))
}

var groupBalanceAdminLedgerColumns = []string{
	"id", "group_id", "name", "i18n", "platform", "group_available", "group_billing_type",
	"source_redeem_code_id", "source_code", "amount", "remaining", "reserved", "available", "expires_at", "created_at",
}

func TestGroupBalanceAdminLedgerReturnsFullLedgerWithoutUserFilter(t *testing.T) {
	db, mock, err := sqlmock.New()
	require.NoError(t, err)
	defer func() { _ = db.Close() }()

	repo := NewGroupBalanceRepository(newGroupBalanceTestEntClient(db))

	now := time.Now().UTC().Truncate(time.Second)
	expFuture := now.Add(48 * time.Hour)
	expPast := now.Add(-2 * time.Hour)
	codeID := int64(77)
	i18nRaw, err := json.Marshal(map[string]map[string]string{"zh": {"name": "Claude 专属"}})
	require.NoError(t, err)

	// available 由 SQL 表达式计算（未过期且分组可用时 GREATEST(remaining - reserved, 0)，否则 0），
	// 夹具按 SQL 各分支输出构造，覆盖正常、已过期、订阅计费分组与分组缺失四种行。
	rows := sqlmock.NewRows(groupBalanceAdminLedgerColumns).
		AddRow(11, int64(1), "Claude Base", i18nRaw, "anthropic", true, "balance", codeID, "GB-1", 100.0, 80.0, 10.0, 70.0, expFuture, now).
		AddRow(12, int64(1), "Claude Base", i18nRaw, "anthropic", true, "balance", nil, "", 20.0, 5.0, 0.0, 0.0, expPast, now).
		AddRow(13, int64(2), "Pro 订阅", nil, "openai", false, "subscription", nil, "GB-3", 50.0, 50.0, 0.0, 0.0, nil, now).
		AddRow(14, int64(9), "", nil, "", false, "balance", nil, "GB-4", 30.0, 12.0, 0.0, 0.0, nil, now)

	mock.ExpectQuery(`(?s)FROM group_balance_grants g\s+LEFT JOIN groups grp ON grp.id = g.group_id\s+WHERE g.user_id = \$1`).
		WithArgs(int64(42)).
		WillReturnRows(rows)

	out, err := repo.AdminLedger(context.Background(), 42)
	require.NoError(t, err)
	require.Len(t, out, 4)

	require.Equal(t, int64(11), out[0].ID)
	require.Equal(t, "Claude Base", out[0].GroupName)
	require.Equal(t, "Claude 专属", out[0].GroupI18n["zh"].Name)
	require.Equal(t, "anthropic", out[0].Platform)
	require.True(t, out[0].GroupAvailable)
	require.Equal(t, "balance", out[0].GroupBillingType)
	require.NotNil(t, out[0].SourceRedeemCodeID)
	require.Equal(t, int64(77), *out[0].SourceRedeemCodeID)
	require.Equal(t, "GB-1", out[0].SourceCode)
	require.InDelta(t, 100, out[0].Amount, 1e-9)
	require.InDelta(t, 80, out[0].Remaining, 1e-9)
	require.InDelta(t, 10, out[0].Reserved, 1e-9)
	require.InDelta(t, 70, out[0].Available, 1e-9)
	require.NotNil(t, out[0].ExpiresAt)
	require.Equal(t, expFuture, *out[0].ExpiresAt)
	require.Equal(t, time.UTC, out[0].CreatedAt.Location())

	require.InDelta(t, 5, out[1].Remaining, 1e-9)
	require.InDelta(t, 0, out[1].Available, 1e-9)
	require.Nil(t, out[1].SourceRedeemCodeID)
	require.Equal(t, expPast, *out[1].ExpiresAt)

	require.False(t, out[2].GroupAvailable)
	require.Equal(t, "subscription", out[2].GroupBillingType)
	require.Nil(t, out[2].ExpiresAt)

	require.Equal(t, int64(9), out[3].GroupID)
	require.Equal(t, "", out[3].GroupName)
	require.False(t, out[3].GroupAvailable)

	require.NoError(t, mock.ExpectationsWereMet())
}

func TestGroupBalanceAdminLedgerEmptyAndNilRepo(t *testing.T) {
	db, mock, err := sqlmock.New()
	require.NoError(t, err)
	defer func() { _ = db.Close() }()

	repo := NewGroupBalanceRepository(newGroupBalanceTestEntClient(db))
	emptyRows := sqlmock.NewRows(groupBalanceAdminLedgerColumns)
	mock.ExpectQuery(`(?s)LEFT JOIN groups grp`).WillReturnRows(emptyRows)

	out, err := repo.AdminLedger(context.Background(), 99)
	require.NoError(t, err)
	require.NotNil(t, out)
	require.Empty(t, out)
	require.NoError(t, mock.ExpectationsWereMet())

	var nilRepo *groupBalanceRepository
	_, err = nilRepo.AdminLedger(context.Background(), 99)
	require.ErrorIs(t, err, service.ErrGroupBalanceServiceUnavailable)
}

func TestGroupBalanceAvailableTotalsByUserIDs(t *testing.T) {
	db, mock, err := sqlmock.New()
	require.NoError(t, err)
	defer func() { _ = db.Close() }()

	repo := NewGroupBalanceRepository(newGroupBalanceTestEntClient(db))

	// 空输入不查询数据库
	empty, err := repo.AvailableTotalsByUserIDs(context.Background(), nil)
	require.NoError(t, err)
	require.NotNil(t, empty)
	require.Empty(t, empty)
	require.NoError(t, mock.ExpectationsWereMet())

	rows := sqlmock.NewRows([]string{"user_id", "sum"}).
		AddRow(int64(1), 45.5).
		AddRow(int64(2), 0.0)
	mock.ExpectQuery(`(?s)SELECT g.user_id, COALESCE\(SUM\(GREATEST\(g.remaining - g.reserved, 0\)\), 0\)`).
		WithArgs(sqlmock.AnyArg()).
		WillReturnRows(rows)

	out, err := repo.AvailableTotalsByUserIDs(context.Background(), []int64{1, 2, 3})
	require.NoError(t, err)
	require.Len(t, out, 2)
	require.InDelta(t, 45.5, out[1], 1e-9)
	require.InDelta(t, 0, out[2], 1e-9)
	require.NoError(t, mock.ExpectationsWereMet())
}
