package service

import (
	"context"
	"io"
	"net/http"
	"sync"
	"time"

	"github.com/LuckyKuang/sub2api-plus/internal/pkg/outboundidentity"
)

func (s *CNProviderQuotaService) watchStepFunInference(req *http.Request, account *Account, resp *http.Response) {
	if s == nil || s.claimStepFunUsageWindow == nil || stepFunAPIKeyUsageMode(account) != stepFunUsageAutomatic ||
		resp == nil || resp.Body == nil || req.Method != http.MethodPost || req.URL.String() != stepFunPlanCNBase+"/chat/completions" {
		return
	}
	generation := cnQuotaGeneration(account)
	if generation == "" {
		return
	}
	identity, ok := outboundidentity.FromContext(req.Context())
	if !ok || identity.AccountID != account.ID {
		return
	}
	accountID := account.ID
	resp.Body = &stepFunUsageResponseBody{ReadCloser: resp.Body, onClose: func() {
		if _, inFlight := s.stepFunUsageInFlight.LoadOrStore(generation, struct{}{}); inFlight {
			return
		}
		go func() {
			defer s.stepFunUsageInFlight.Delete(generation)
			ctx, cancel := context.WithTimeout(outboundidentity.WithIdentity(context.Background(), identity), cnQuotaUpstreamTimeout+5*time.Second)
			defer cancel()
			s.refreshStepFunUsageAfterInference(ctx, accountID, generation)
		}()
	}}
}

func (s *CNProviderQuotaService) refreshStepFunUsageAfterInference(ctx context.Context, accountID int64, generation string) {
	// Retain the lease on failure. Each active window gets one attempt across replicas.
	claimed, err := s.claimStepFunUsageWindow(ctx, "stepfun:usage:auto:"+generation, time.Hour)
	if err != nil || !claimed {
		return
	}
	account, err := s.accountRepo.GetByID(ctx, accountID)
	if err != nil || stepFunAPIKeyUsageMode(account) != stepFunUsageAutomatic || cnQuotaGeneration(account) != generation {
		return
	}
	_, _ = s.QueryUsageForAccount(ctx, account)
}

type stepFunUsageResponseBody struct {
	io.ReadCloser
	onClose func()
	once    sync.Once
}

func (b *stepFunUsageResponseBody) Close() error {
	err := b.ReadCloser.Close()
	b.once.Do(b.onClose)
	return err
}
