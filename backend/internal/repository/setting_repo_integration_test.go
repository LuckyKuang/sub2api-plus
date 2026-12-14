//go:build integration

package repository

import (
	"context"
	"strconv"
	"sync"
	"testing"

	"github.com/LuckyKuang/sub2api-plus/internal/service"
	"github.com/stretchr/testify/require"
	"github.com/stretchr/testify/suite"
)

type SettingRepoSuite struct {
	suite.Suite
	ctx  context.Context
	repo *settingRepository
}

func (s *SettingRepoSuite) SetupTest() {
	s.ctx = context.Background()
	tx := testEntTx(s.T())
	s.repo = NewSettingRepository(tx.Client()).(*settingRepository)
}

func TestSettingRepoSuite(t *testing.T) {
	suite.Run(t, new(SettingRepoSuite))
}

func (s *SettingRepoSuite) TestSetAndGetValue() {
	s.Require().NoError(s.repo.Set(s.ctx, "k1", "v1"), "Set")
	got, err := s.repo.GetValue(s.ctx, "k1")
	s.Require().NoError(err, "GetValue")
	s.Require().Equal("v1", got, "GetValue mismatch")
}

func (s *SettingRepoSuite) TestSet_Upsert() {
	s.Require().NoError(s.repo.Set(s.ctx, "k1", "v1"), "Set")
	s.Require().NoError(s.repo.Set(s.ctx, "k1", "v2"), "Set upsert")
	got, err := s.repo.GetValue(s.ctx, "k1")
	s.Require().NoError(err, "GetValue after upsert")
	s.Require().Equal("v2", got, "upsert mismatch")
}

func (s *SettingRepoSuite) TestGetValue_Missing() {
	_, err := s.repo.GetValue(s.ctx, "nonexistent")
	s.Require().Error(err, "expected error for missing key")
	s.Require().ErrorIs(err, service.ErrSettingNotFound)
}

func (s *SettingRepoSuite) TestSetMultiple_AndGetMultiple() {
	s.Require().NoError(s.repo.SetMultiple(s.ctx, map[string]string{"k2": "v2", "k3": "v3"}), "SetMultiple")
	m, err := s.repo.GetMultiple(s.ctx, []string{"k2", "k3"})
	s.Require().NoError(err, "GetMultiple")
	s.Require().Equal("v2", m["k2"])
	s.Require().Equal("v3", m["k3"])
}

func (s *SettingRepoSuite) TestGetMultiple_EmptyKeys() {
	m, err := s.repo.GetMultiple(s.ctx, []string{})
	s.Require().NoError(err, "GetMultiple with empty keys")
	s.Require().Empty(m, "expected empty map")
}

func (s *SettingRepoSuite) TestGetMultiple_Subset() {
	s.Require().NoError(s.repo.SetMultiple(s.ctx, map[string]string{"a": "1", "b": "2", "c": "3"}))
	m, err := s.repo.GetMultiple(s.ctx, []string{"a", "c", "nonexistent"})
	s.Require().NoError(err, "GetMultiple subset")
	s.Require().Equal("1", m["a"])
	s.Require().Equal("3", m["c"])
	_, exists := m["nonexistent"]
	s.Require().False(exists, "nonexistent key should not be in map")
}

func (s *SettingRepoSuite) TestCompareAndSetSettingsMissingRowsSerialize() {
	// Two independent clients, so the placeholder rows serialize the two
	// first-write transactions on an upgraded database.
	repoA := NewSettingRepository(testEntClient(s.T())).(*settingRepository)
	repoB := NewSettingRepository(testEntClient(s.T())).(*settingRepository)
	keyA := "cas_missing_first_a"
	keyB := "cas_missing_first_b"
	cleanup := func() {
		_ = repoA.SetMultiple(context.Background(), map[string]string{keyA: "", keyB: ""})
	}
	defer cleanup()
	cleanup()

	expected := map[string]string{keyA: "", keyB: ""}
	type result struct {
		applied bool
		err     error
	}
	start := make(chan struct{})
	results := make(chan result, 2)
	for _, repo := range []*settingRepository{repoA, repoB} {
		go func(repo *settingRepository) {
			<-start
			applied, err := repo.CompareAndSetSettings(context.Background(), expected, map[string]string{keyA: "A", keyB: "B"})
			results <- result{applied: applied, err: err}
		}(repo)
	}
	close(start)
	first, second := <-results, <-results
	require.NoError(s.T(), first.err)
	require.NoError(s.T(), second.err)
	applied := 0
	if first.applied {
		applied++
	}
	if second.applied {
		applied++
	}
	require.Equal(s.T(), 1, applied, "exactly one first write must commit")
	values, err := repoA.GetMultiple(context.Background(), []string{keyA, keyB})
	require.NoError(s.T(), err)
	require.Equal(s.T(), map[string]string{keyA: "A", keyB: "B"}, values)
}

func (s *SettingRepoSuite) TestGetAll() {
	s.Require().NoError(s.repo.SetMultiple(s.ctx, map[string]string{"x": "1", "y": "2"}))
	all, err := s.repo.GetAll(s.ctx)
	s.Require().NoError(err, "GetAll")
	s.Require().GreaterOrEqual(len(all), 2, "expected at least 2 settings")
	s.Require().Equal("1", all["x"])
	s.Require().Equal("2", all["y"])
}

func (s *SettingRepoSuite) TestDelete() {
	s.Require().NoError(s.repo.Set(s.ctx, "todelete", "val"))
	s.Require().NoError(s.repo.Delete(s.ctx, "todelete"), "Delete")
	_, err := s.repo.GetValue(s.ctx, "todelete")
	s.Require().Error(err, "expected missing key error after Delete")
	s.Require().ErrorIs(err, service.ErrSettingNotFound)
}

func (s *SettingRepoSuite) TestDelete_Idempotent() {
	// Delete a key that doesn't exist should not error
	s.Require().NoError(s.repo.Delete(s.ctx, "nonexistent_delete"), "Delete nonexistent should be idempotent")
}

func (s *SettingRepoSuite) TestSetMultiple_Upsert() {
	s.Require().NoError(s.repo.Set(s.ctx, "upsert_key", "old_value"))
	s.Require().NoError(s.repo.SetMultiple(s.ctx, map[string]string{"upsert_key": "new_value", "new_key": "new_val"}))

	got, err := s.repo.GetValue(s.ctx, "upsert_key")
	s.Require().NoError(err)
	s.Require().Equal("new_value", got, "SetMultiple should upsert existing key")

	got2, err := s.repo.GetValue(s.ctx, "new_key")
	s.Require().NoError(err)
	s.Require().Equal("new_val", got2)
}

// TestSet_EmptyValue 测试保存空字符串值
// 这是一个回归测试，确保可选设置（如站点Logo、API端点地址等）可以保存为空字符串
func (s *SettingRepoSuite) TestSet_EmptyValue() {
	// 测试 Set 方法保存空值
	s.Require().NoError(s.repo.Set(s.ctx, "empty_key", ""), "Set with empty value should succeed")

	got, err := s.repo.GetValue(s.ctx, "empty_key")
	s.Require().NoError(err, "GetValue for empty value")
	s.Require().Equal("", got, "empty value should be preserved")
}

// TestSetMultiple_WithEmptyValues 测试批量保存包含空字符串的设置
// 模拟用户保存站点设置时部分字段为空的场景
func (s *SettingRepoSuite) TestSetMultiple_WithEmptyValues() {
	// 模拟保存站点设置，部分字段有值，部分字段为空
	settings := map[string]string{
		"site_name":     "Sub2api",
		"site_subtitle": "Subscription to API",
		"site_logo":     "", // 用户未上传Logo
		"api_base_url":  "", // 用户未设置API地址
		"contact_info":  "", // 用户未设置联系方式
		"doc_url":       "", // 用户未设置文档链接
	}

	s.Require().NoError(s.repo.SetMultiple(s.ctx, settings), "SetMultiple with empty values should succeed")

	// 验证所有值都正确保存
	result, err := s.repo.GetMultiple(s.ctx, []string{"site_name", "site_subtitle", "site_logo", "api_base_url", "contact_info", "doc_url"})
	s.Require().NoError(err, "GetMultiple after SetMultiple with empty values")

	s.Require().Equal("Sub2api", result["site_name"])
	s.Require().Equal("Subscription to API", result["site_subtitle"])
	s.Require().Equal("", result["site_logo"], "empty site_logo should be preserved")
	s.Require().Equal("", result["api_base_url"], "empty api_base_url should be preserved")
	s.Require().Equal("", result["contact_info"], "empty contact_info should be preserved")
	s.Require().Equal("", result["doc_url"], "empty doc_url should be preserved")
}

// TestSetMultiple_UpdateToEmpty 测试将已有值更新为空字符串
// 确保用户可以清空之前设置的值
func (s *SettingRepoSuite) TestSetMultiple_UpdateToEmpty() {
	// 先设置非空值
	s.Require().NoError(s.repo.Set(s.ctx, "clearable_key", "initial_value"))

	got, err := s.repo.GetValue(s.ctx, "clearable_key")
	s.Require().NoError(err)
	s.Require().Equal("initial_value", got)

	// 更新为空值
	s.Require().NoError(s.repo.SetMultiple(s.ctx, map[string]string{"clearable_key": ""}), "Update to empty should succeed")

	got, err = s.repo.GetValue(s.ctx, "clearable_key")
	s.Require().NoError(err)
	s.Require().Equal("", got, "value should be updated to empty string")
}

func TestSettingRepositoryClientDisconnectGenerationWriteIsAtomic(t *testing.T) {
	ctx := context.Background()
	repo := NewSettingRepository(testEntClient(t)).(*settingRepository)
	require := require.New(t)
	require.NoError(repo.SetMultiple(ctx, map[string]string{
		service.SettingKeyClientDisconnectConsecutiveBanEnabled:    "true",
		service.SettingKeyClientDisconnectConsecutiveBanGeneration: "100",
	}))

	start := make(chan struct{})
	results := make(chan int64, 2)
	errors := make(chan error, 2)
	var workers sync.WaitGroup
	for i := 0; i < 2; i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			<-start
			generation, err := repo.SetMultipleWithClientDisconnectRiskGeneration(ctx, map[string]string{
				service.SettingKeyClientDisconnectConsecutiveBanEnabled:   "false",
				service.SettingKeyClientDisconnectConsecutiveBanThreshold: "10",
			})
			results <- generation
			errors <- err
		}()
	}
	close(start)
	workers.Wait()
	close(results)
	close(errors)
	for err := range errors {
		require.NoError(err)
	}
	for generation := range results {
		require.Equal(int64(101), generation)
	}

	values, err := repo.GetMultiple(ctx, []string{
		service.SettingKeyClientDisconnectConsecutiveBanEnabled,
		service.SettingKeyClientDisconnectConsecutiveBanGeneration,
	})
	require.NoError(err)
	require.Equal("false", values[service.SettingKeyClientDisconnectConsecutiveBanEnabled])
	require.Equal(strconv.FormatInt(101, 10), values[service.SettingKeyClientDisconnectConsecutiveBanGeneration])
}

// Concurrent edits to text and scheduling share one revision, even on first save.
func TestCodexAutoSwitchAndMessageCommitTogether(t *testing.T) {
	ctx := context.Background()
	repo := NewSettingRepository(testEntClient(t))
	keys := []string{service.SettingKeyOpenAIErrorMessagesNormalized, service.SettingKeyOpenAIErrorMessageOverrides, service.SettingKeyOpenAIErrorAutoSwitch}
	previous, err := repo.GetMultiple(ctx, keys)
	require.NoError(t, err)
	t.Cleanup(func() {
		for _, key := range keys {
			if value, ok := previous[key]; ok {
				require.NoError(t, repo.Set(ctx, key, value))
			} else {
				require.NoError(t, repo.Delete(ctx, key))
			}
		}
	})
	for _, key := range keys {
		require.NoError(t, repo.Delete(ctx, key))
	}
	first, second := service.NewSettingService(repo, nil), service.NewSettingService(repo, nil)
	revision := first.CodexPublicErrorSnapshot(ctx).Revision
	require.Equal(t, revision, second.CodexPublicErrorSnapshot(ctx).Revision)
	on, text := true, "busy"
	saved, err := first.SaveCodexPublicErrorSettings(ctx, revision, &on, map[string]*string{"model_overloaded": &text}, map[string]*bool{"model_overloaded": &on})
	require.NoError(t, err)
	_, err = second.SaveCodexPublicErrorSettings(ctx, revision, nil, map[string]*string{"model_overloaded": nil}, nil)
	require.ErrorIs(t, err, service.ErrCodexPublicErrorRevisionConflict)
	reloaded := service.NewSettingService(repo, nil).CodexPublicErrorSnapshot(ctx)
	require.Equal(t, saved.Revision, reloaded.Revision)
	var active []string
	for _, item := range reloaded.Items {
		if item.AutoSwitch {
			active = append(active, item.Key)
			require.Equal(t, "busy", item.EffectiveMessage)
		}
	}
	require.Equal(t, []string{"model_overloaded"}, active)
}
