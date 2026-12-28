//go:build unit

package service

import (
	"context"
	"errors"
	"testing"

	infraerrors "github.com/LuckyKuang/sub2api-plus/internal/pkg/errors"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/frontendflavor"
	"github.com/stretchr/testify/require"
)

type frontendSettingRepoStub struct {
	values   map[string]string
	getErr   error
	setErr   error
	setCalls int
}

func (s *frontendSettingRepoStub) Get(_ context.Context, key string) (*Setting, error) {
	value, ok := s.values[key]
	if !ok {
		return nil, ErrSettingNotFound
	}
	return &Setting{Key: key, Value: value}, nil
}

func (s *frontendSettingRepoStub) GetValue(_ context.Context, key string) (string, error) {
	if s.getErr != nil {
		return "", s.getErr
	}
	value, ok := s.values[key]
	if !ok {
		return "", ErrSettingNotFound
	}
	return value, nil
}

func (s *frontendSettingRepoStub) Set(_ context.Context, key, value string) error {
	if s.setErr != nil {
		return s.setErr
	}
	s.setCalls++
	if s.values == nil {
		s.values = map[string]string{}
	}
	s.values[key] = value
	return nil
}

func (s *frontendSettingRepoStub) GetMultiple(context.Context, []string) (map[string]string, error) {
	panic("unexpected GetMultiple")
}
func (s *frontendSettingRepoStub) SetMultiple(context.Context, map[string]string) error {
	panic("unexpected SetMultiple")
}
func (s *frontendSettingRepoStub) GetAll(context.Context) (map[string]string, error) {
	panic("unexpected GetAll")
}
func (s *frontendSettingRepoStub) Delete(context.Context, string) error {
	panic("unexpected Delete")
}

func TestSettingServiceFrontendDefaultFallbackAndPersistence(t *testing.T) {
	for _, tc := range []struct {
		name   string
		values map[string]string
		getErr error
		want   string
	}{
		{name: "missing", values: map[string]string{}, want: frontendflavor.React},
		{name: "invalid", values: map[string]string{SettingKeyFrontendDefault: "svelte"}, want: frontendflavor.React},
		{name: "read_error", getErr: errors.New("read failed"), want: frontendflavor.React},
		{name: "react", values: map[string]string{SettingKeyFrontendDefault: "react"}, want: frontendflavor.React},
		{name: "vue", values: map[string]string{SettingKeyFrontendDefault: "vue"}, want: frontendflavor.Vue},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &frontendSettingRepoStub{values: tc.values, getErr: tc.getErr}
			svc := NewSettingService(repo, nil)
			require.Equal(t, tc.want, svc.GetFrontendDefault(context.Background()))
		})
	}
}

func TestSettingServiceFrontendDefaultReadsPersistedChanges(t *testing.T) {
	repo := &frontendSettingRepoStub{values: map[string]string{SettingKeyFrontendDefault: frontendflavor.React}}
	svc := NewSettingService(repo, nil)
	require.Equal(t, frontendflavor.React, svc.GetFrontendDefault(context.Background()))
	repo.values[SettingKeyFrontendDefault] = frontendflavor.Vue
	require.Equal(t, frontendflavor.Vue, svc.GetFrontendDefault(context.Background()))
}

func TestSettingServiceSetFrontendDefaultAllowsExplicitVueRollback(t *testing.T) {
	repo := &frontendSettingRepoStub{values: map[string]string{}}
	svc := NewSettingService(repo, nil)

	require.NoError(t, svc.SetFrontendDefault(context.Background(), "VUE"))
	require.Equal(t, frontendflavor.Vue, repo.values[SettingKeyFrontendDefault])
	require.Equal(t, frontendflavor.Vue, svc.GetFrontendDefault(context.Background()))
}

func TestSettingServiceSetFrontendDefault(t *testing.T) {
	repo := &frontendSettingRepoStub{values: map[string]string{}}
	svc := NewSettingService(repo, nil)
	callbacks := 0
	svc.SetOnUpdateCallback(func() { callbacks++ })

	require.Error(t, svc.SetFrontendDefault(context.Background(), "svelte"))
	require.True(t, infraerrors.IsBadRequest(svc.SetFrontendDefault(context.Background(), "")))
	require.Zero(t, repo.setCalls)
	require.Zero(t, callbacks)

	require.NoError(t, svc.SetFrontendDefault(context.Background(), "REACT"))
	require.Equal(t, frontendflavor.React, repo.values[SettingKeyFrontendDefault])
	require.Equal(t, frontendflavor.React, svc.GetFrontendDefault(context.Background()))
	require.Equal(t, 1, repo.setCalls)
	require.Equal(t, 1, callbacks)

	repo.setErr = errors.New("write failed")
	require.Error(t, svc.SetFrontendDefault(context.Background(), frontendflavor.Vue))
	require.Equal(t, frontendflavor.React, svc.GetFrontendDefault(context.Background()))
	require.Equal(t, 1, callbacks)
}
