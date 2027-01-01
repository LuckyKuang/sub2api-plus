//go:build unit || !integration

package adminaccess

import "testing"

func TestScopedPermissionCatalogRequiresExplicitGrant(t *testing.T) {
	for _, id := range []string{"accounts.identity.read", "accounts.usage.read", "accounts.options.write", "accounts.rate.write", "groups.list.read", "groups.capacity.read", "openai.tokens.refresh"} {
		found := false
		for _, entry := range PermissionCatalog() {
			if entry.ID == id {
				found = true
			}
		}
		if !found {
			t.Errorf("权限未登记: %s", id)
		}
	}
	if RouteAllowed(Policy{}, "POST", "/api/v1/admin/openai/refresh-token") {
		t.Fatal("旧策略不得继承新增权限")
	}
}

func TestUserGroupBalanceAdminRoutesRequireBalanceReadPermission(t *testing.T) {
	for _, route := range [][2]string{
		{"GET", "/api/v1/admin/users/:id/group-balances"},
		{"POST", "/api/v1/admin/users/group-balances/available"},
	} {
		p := Policy{GlobalPermissions: []string{"users.balance.read"}}
		if !RouteAllowed(p, route[0], route[1]) {
			t.Fatalf("users.balance.read 应允许 %s %s", route[0], route[1])
		}
		if RouteAllowed(Policy{GlobalPermissions: []string{"users.read"}}, route[0], route[1]) {
			t.Fatalf("users.read 不应允许 %s %s", route[0], route[1])
		}
	}
}
