//go:build unit

package service

import (
	"context"
	"encoding/json"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// Scenario: Stop wakes idle and over-limit workers, waits for an in-flight
// record to finish, and is safe to repeat on services without workers.
func TestContentModerationStopEndsBackgroundGoroutines(t *testing.T) {
	cfg := defaultContentModerationConfig()
	cfg.Enabled = true
	cfg.Mode = ContentModerationModePreBlock
	cfg.WorkerCount = 2
	rawCfg, err := json.Marshal(cfg)
	require.NoError(t, err)

	repo := &contentModerationBlockingLogRepo{
		contentModerationTestRepo: &contentModerationTestRepo{},
		entered:                   make(chan struct{}),
		release:                   make(chan struct{}),
	}
	releaseTask := sync.OnceFunc(func() { close(repo.release) })
	t.Cleanup(releaseTask)
	var svc *ContentModerationService

	svc = NewContentModerationService(
		&contentModerationTestSettingRepo{values: map[string]string{
			SettingKeyRiskControlEnabled:      "true",
			SettingKeyContentModerationConfig: string(rawCfg),
		}},
		repo,
		&contentModerationTestHashCache{},
		nil, nil, nil, nil, nil,
	)
	t.Cleanup(func() {
		releaseTask()
		svc.Stop()
	})
	svc.enqueueRecord(ContentModerationCheckInput{}, cfg, &ContentModerationLog{
		RequestID: "stop-in-flight",
		Mode:      ContentModerationModePreBlock,
		Action:    ContentModerationActionAllow,
	}, "", false, false)

	select {
	case <-repo.entered:
	case <-time.After(5 * time.Second):
		t.Fatal("no worker picked up the queued task")
	}

	done := stopContentModerationInBackground(svc, 2)
	select {
	case <-done:
		t.Fatal("Stop returned while a worker was still processing a task")
	case <-time.After(100 * time.Millisecond):
	}
	releaseTask()
	requireContentModerationStopReturns(t, done, "service with workers")
	require.Equal(t, int64(1), svc.asyncProcessed.Load())
	require.Len(t, repo.snapshotLogs(), 1)
	requireContentModerationStopReturns(t, stopContentModerationInBackground(svc, 1), "repeated Stop")

	requireContentModerationStopReturns(t,
		stopContentModerationInBackground(NewContentModerationService(nil, nil, nil, nil, nil, nil, nil, nil), 1),
		"service without workers")
	requireContentModerationStopReturns(t, stopContentModerationInBackground(&ContentModerationService{}, 1), "zero-value service")
}

// Scenario: Stop also waits for an asynchronous runtime snapshot refresh that
// began before shutdown, so tests cannot leak that goroutine either.
func TestContentModerationStopWaitsForRuntimeSnapshotRefresh(t *testing.T) {
	settings := &contentModerationRuntimeSettingRepo{values: map[string]string{
		SettingKeyRiskControlEnabled:      "true",
		SettingKeyContentModerationConfig: runtimeCacheTestConfig(t, "blocked"),
	}}
	svc := runtimeCacheTestService(settings, time.Nanosecond)
	_, err := svc.loadRuntimeSnapshot(context.Background())
	require.NoError(t, err)

	started := make(chan struct{}, 1)
	release := make(chan struct{})
	releaseRefresh := sync.OnceFunc(func() { close(release) })
	t.Cleanup(releaseRefresh)
	settings.blockNextMultiple(started, release)
	_, err = svc.loadRuntimeSnapshot(context.Background())
	require.NoError(t, err)
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("runtime snapshot refresh did not start")
	}

	done := stopContentModerationInBackground(svc, 1)
	select {
	case <-done:
		t.Fatal("Stop returned while a runtime snapshot refresh was still running")
	case <-time.After(100 * time.Millisecond):
	}
	releaseRefresh()
	requireContentModerationStopReturns(t, done, "service with an in-flight refresh")
}

func stopContentModerationInBackground(svc *ContentModerationService, times int) <-chan struct{} {
	done := make(chan struct{})
	go func() {
		for range times {
			svc.Stop()
		}
		close(done)
	}()
	return done
}

func requireContentModerationStopReturns(t *testing.T, done <-chan struct{}, what string) {
	t.Helper()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatalf("Stop did not return within 5s on a %s", what)
	}
}

type contentModerationBlockingLogRepo struct {
	*contentModerationTestRepo
	entered chan struct{}
	release chan struct{}
	once    sync.Once
}

func (r *contentModerationBlockingLogRepo) CreateLog(ctx context.Context, log *ContentModerationLog) error {
	r.once.Do(func() { close(r.entered) })
	<-r.release
	return r.contentModerationTestRepo.CreateLog(ctx, log)
}
