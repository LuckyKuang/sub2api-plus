//go:build unit

package service

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/stretchr/testify/require"
)

// docs/CHANNEL_MONITOR.md: all day, inclusive start, exclusive end and overnight.
func TestChannelMonitorDailyWindow(t *testing.T) {
	for _, tc := range []struct {
		window, clock string
		open          bool
	}{
		{"", "00:00:00", true},
		{"08:00-18:00", "07:59:59", false},
		{"08:00-18:00", "08:00:00", true},
		{"08:00-18:00", "17:59:59", true},
		{"08:00-18:00", "18:00:00", false},
		{"22:00-06:00", "22:00:00", true},
		{"22:00-06:00", "00:00:00", true},
		{"22:00-06:00", "06:00:00", false},
		{"22:00-06:00", "14:00:00", false},
	} {
		now, err := time.ParseInLocation(time.TimeOnly, tc.clock, time.FixedZone("local", 8*3600))
		require.NoError(t, err)
		require.NoError(t, validateMonitorWindow(tc.window))
		require.Equal(t, tc.open, monitorWindowOpen(tc.window, now), tc)
	}
}

// Invalid create/update must fail. Omitted updates preserve the window and "" clears it.
func TestChannelMonitorWindowValidation(t *testing.T) {
	m := &ChannelMonitor{Provider: MonitorProviderOpenAI, Endpoint: "https://example.test", DailyWindow: "08:00-18:00"}
	for _, value := range []string{"08:00", "8:00-18:00", "24:00-00:00", "12:00-17:60", "00:00-00:00", "08:00-18:00:00"} {
		err := validateCreateParams(ChannelMonitorCreateParams{Provider: MonitorProviderOpenAI, IntervalSeconds: 60, DailyWindow: value})
		require.ErrorIs(t, err, ErrChannelMonitorInvalidWindow, value)
		require.ErrorIs(t, applyMonitorUpdate(m, ChannelMonitorUpdateParams{DailyWindow: &value}), ErrChannelMonitorInvalidWindow)
	}
	require.NoError(t, applyMonitorUpdate(m, ChannelMonitorUpdateParams{}))
	require.Equal(t, "08:00-18:00", m.DailyWindow)
	for _, value := range []string{"22:00-06:00", ""} {
		require.NoError(t, applyMonitorUpdate(m, ChannelMonitorUpdateParams{DailyWindow: &value}))
		require.Equal(t, value, m.DailyWindow)
	}
}

// A one-minute window must fire at opening even with an hourly interval.
// No immediate startup probe, catch-up burst, or extra probe at closing.
func TestChannelMonitorWindowScheduler(t *testing.T) {
	svc := &stubMonitorSvc{}
	runner := newRunnerForTest(svc)
	defer runner.Stop()
	synctest.Test(t, func(t *testing.T) {
		start := time.Now().Add(time.Minute)
		svc.enabled = []*ChannelMonitor{{
			ID: 1, Enabled: true, IntervalSeconds: 3600,
			DailyWindow: start.Format("15:04") + "-" + start.Add(time.Minute).Format("15:04"),
		}}
		runner.Start()
		defer func() {
			runner.parentCancel()
			runner.wg.Wait()
		}()
		synctest.Wait()
		require.Zero(t, svc.runCount.Load())
		time.Sleep(time.Minute)
		synctest.Wait()
		require.Equal(t, int64(1), svc.runCount.Load())
		time.Sleep(23 * time.Hour)
		synctest.Wait()
		require.Equal(t, int64(1), svc.runCount.Load())
		time.Sleep(time.Hour)
		synctest.Wait()
		require.Equal(t, int64(2), svc.runCount.Load())
	})
}

// docs/CHANNEL_MONITOR.md: finish requests already sent, but a slow ping must
// not start a model call after closing, nor a slow model a new quota fetch.
func TestChannelMonitorWindowClosesDuringCheck(t *testing.T) {
	for _, slowMethod := range []string{http.MethodHead, http.MethodPost} {
		t.Run(slowMethod, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				start := time.Now()
				time.Sleep(59 * time.Second)
				repo := &quotaModeRepoStub{monitor: &ChannelMonitor{
					ID: 1, Provider: MonitorProviderOpenAI, Endpoint: "https://example.test", PrimaryModel: "model",
					CheckMode: MonitorCheckModeQuotaProbe, AccountID: int64Ptr(9), APIKey: "OLD:test",
					DailyWindow: start.Format("15:04") + "-" + start.Add(time.Minute).Format("15:04"),
				}}
				svc := newQuotaModeService(repo)
				originalPing, originalModel := monitorPingHTTPClient, monitorHTTPClient
				defer func() { monitorPingHTTPClient, monitorHTTPClient = originalPing, originalModel }()
				var methods []string
				monitorHTTPClient = &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
					methods = append(methods, r.Method)
					if r.Method == slowMethod {
						time.Sleep(time.Second)
					}
					return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("{}"))}, nil
				})}
				monitorPingHTTPClient = monitorHTTPClient
				results, err := svc.RunCheck(context.Background(), 1)
				if slowMethod == http.MethodHead {
					require.ErrorIs(t, err, ErrChannelMonitorOutsideWindow)
					require.Equal(t, []string{"HEAD"}, methods)
					require.Empty(t, repo.history)
					require.Empty(t, repo.markedIDs)
					return
				}
				require.NoError(t, err)
				require.Equal(t, []string{"HEAD", "POST"}, methods)
				require.Len(t, results, 1)
				require.Nil(t, results[0].Quota)
				require.Len(t, repo.history, 1)
				require.Equal(t, []int64{1}, repo.markedIDs)
			})
		})
	}
}

// The shared manual/worker gate must stop ping, model and quota traffic without
// recording a failure or touching last_checked_at, including V3 extra probes.
func TestChannelMonitorWindowRunCheck(t *testing.T) {
	swapMonitorHTTPClient(t)
	original := monitorPingHTTPClient
	monitorPingHTTPClient = monitorHTTPClient
	t.Cleanup(func() { monitorPingHTTPClient = original })
	var requests atomic.Int64
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		requests.Add(1)
	}))
	defer server.Close()
	for _, mode := range []string{ChannelMonitorModeV1, ChannelMonitorModeV3} {
		for _, check := range []string{MonitorCheckModeProbe, MonitorCheckModeQuota, MonitorCheckModeQuotaProbe} {
			now := time.Now()
			repo := &quotaModeRepoStub{monitor: &ChannelMonitor{
				ID: 1, Provider: MonitorProviderOpenAI, Endpoint: server.URL, PrimaryModel: "model",
				CheckMode: check, AccountID: int64Ptr(9), APIKey: "OLD:test",
				DailyWindow: now.Add(3*time.Hour).Format("15:04") + "-" + now.Add(4*time.Hour).Format("15:04"),
			}}
			svc := newQuotaModeService(repo)
			svc.SetRuntimeReader(channelMonitorRuntimeStub{rt: ChannelMonitorRuntime{Enabled: true, Mode: mode, V1Enabled: true}})
			usage := &stubMonitorUsageSource{}
			svc.SetQuotaFetcher(newQuotaModeFetcher(map[int64]*Account{9: {ID: 9, Platform: "openai", Type: "oauth"}}, usage))
			results, err := svc.RunCheck(context.Background(), 1)
			require.ErrorIs(t, err, ErrChannelMonitorOutsideWindow)
			require.Nil(t, results)
			require.Zero(t, requests.Load())
			require.Zero(t, usage.getCalls())
			require.Empty(t, repo.history)
			require.Empty(t, repo.markedIDs)
		}
	}
}
