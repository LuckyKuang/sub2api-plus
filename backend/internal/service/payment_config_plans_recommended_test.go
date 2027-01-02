//go:build unit || !integration

package service

import (
	"context"
	"testing"
)

func TestPlanRecommendedFlagPersistsOnCreateAndPatch(t *testing.T) {
	client := newPaymentConfigServiceTestClient(t)
	svc := &PaymentConfigService{entClient: client}
	ctx := context.Background()

	plan, err := svc.CreatePlan(ctx, CreatePlanRequest{
		GroupID:      1,
		Name:         "Recommended plan",
		Price:        9.99,
		ValidityDays: 30,
		ValidityUnit: "days",
		ForSale:      true,
		Recommended:  true,
	})
	if err != nil {
		t.Fatalf("CreatePlan returned error: %v", err)
	}
	if !plan.Recommended {
		t.Fatal("expected created plan to keep recommended=true")
	}

	disabled := false
	updated, err := svc.UpdatePlan(ctx, int64(plan.ID), UpdatePlanRequest{Recommended: &disabled})
	if err != nil {
		t.Fatalf("UpdatePlan returned error: %v", err)
	}
	if updated.Recommended {
		t.Fatal("expected recommended to be cleared by patch")
	}

	// A patch that does not mention recommended must leave the stored value alone.
	name := "Renamed plan"
	updated, err = svc.UpdatePlan(ctx, int64(plan.ID), UpdatePlanRequest{Name: &name})
	if err != nil {
		t.Fatalf("UpdatePlan rename returned error: %v", err)
	}
	if updated.Recommended {
		t.Fatal("expected unrelated patch to preserve recommended=false")
	}

	enabled := true
	updated, err = svc.UpdatePlan(ctx, int64(plan.ID), UpdatePlanRequest{Recommended: &enabled})
	if err != nil {
		t.Fatalf("UpdatePlan enable returned error: %v", err)
	}
	if !updated.Recommended {
		t.Fatal("expected recommended to be enabled by patch")
	}

	plain, err := svc.CreatePlan(ctx, CreatePlanRequest{
		GroupID:      1,
		Name:         "Plain plan",
		Price:        4.99,
		ValidityDays: 30,
		ValidityUnit: "days",
		ForSale:      true,
	})
	if err != nil {
		t.Fatalf("CreatePlan plain returned error: %v", err)
	}
	if plain.Recommended {
		t.Fatal("expected recommended to default to false")
	}
}

func TestListPlansForSaleOrdersEqualSortOrderByID(t *testing.T) {
	client := newPaymentConfigServiceTestClient(t)
	svc := &PaymentConfigService{entClient: client}
	ctx := context.Background()

	ids := make([]int64, 0, 3)
	for _, name := range []string{"First", "Second", "Third"} {
		plan, err := svc.CreatePlan(ctx, CreatePlanRequest{
			GroupID:      1,
			Name:         name,
			Price:        9.99,
			ValidityDays: 30,
			ValidityUnit: "days",
			ForSale:      true,
			SortOrder:    1,
		})
		if err != nil {
			t.Fatalf("CreatePlan %s returned error: %v", name, err)
		}
		ids = append(ids, int64(plan.ID))
	}

	plans, err := svc.ListPlansForSale(ctx)
	if err != nil {
		t.Fatalf("ListPlansForSale returned error: %v", err)
	}
	if len(plans) != len(ids) {
		t.Fatalf("ListPlansForSale returned %d plans, want %d", len(plans), len(ids))
	}
	for i, plan := range plans {
		if int64(plan.ID) != ids[i] {
			t.Fatalf("plan[%d] id = %d, want %d (stable sort_order tie-break)", i, plan.ID, ids[i])
		}
	}
}
