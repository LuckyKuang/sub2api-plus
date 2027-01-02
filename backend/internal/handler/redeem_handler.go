package handler

import (
	"strconv"

	"github.com/LuckyKuang/sub2api-plus/internal/handler/dto"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/pagination"
	"github.com/LuckyKuang/sub2api-plus/internal/pkg/response"
	middleware2 "github.com/LuckyKuang/sub2api-plus/internal/server/middleware"
	"github.com/LuckyKuang/sub2api-plus/internal/service"

	"github.com/gin-gonic/gin"
)

// RedeemHandler handles redeem code-related requests
type RedeemHandler struct {
	redeemService *service.RedeemService
}

// NewRedeemHandler creates a new RedeemHandler
func NewRedeemHandler(redeemService *service.RedeemService) *RedeemHandler {
	return &RedeemHandler{
		redeemService: redeemService,
	}
}

// RedeemRequest represents the redeem code request payload
type RedeemRequest struct {
	Code string `json:"code" binding:"required"`
}

// RedeemResponse represents the redeem response
type RedeemResponse struct {
	Message        string   `json:"message"`
	Type           string   `json:"type"`
	Value          float64  `json:"value"`
	NewBalance     *float64 `json:"new_balance,omitempty"`
	NewConcurrency *int     `json:"new_concurrency,omitempty"`
}

// Redeem handles redeeming a code
// POST /api/v1/redeem
func (h *RedeemHandler) Redeem(c *gin.Context) {
	subject, ok := middleware2.GetAuthSubjectFromContext(c)
	if !ok {
		response.Unauthorized(c, "User not authenticated")
		return
	}

	var req RedeemRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid request: "+err.Error())
		return
	}

	result, err := h.redeemService.Redeem(c.Request.Context(), subject.UserID, req.Code)
	if err != nil {
		response.ErrorFrom(c, err)
		return
	}

	response.Success(c, dto.RedeemCodeFromService(result).Localized(c.GetHeader("Accept-Language")))
}

// GetGroupBalances 返回当前访问主体按分组汇总的可用分组余额。
// GET /api/v1/redeem/group-balances
func (h *RedeemHandler) GetGroupBalances(c *gin.Context) {
	subject, ok := middleware2.GetReadSubjectFromContext(c)
	if !ok {
		response.Unauthorized(c, "User not authenticated")
		return
	}

	summaries, err := h.redeemService.GetUserGroupBalances(c.Request.Context(), subject.UserID)
	if err != nil {
		response.ErrorFrom(c, err)
		return
	}

	response.Success(c, dto.GroupBalanceSummariesFromService(summaries, c.GetHeader("Accept-Language")))
}

// GetAdminUserGroupBalances 返回指定用户的分组余额完整批次台账（含已用完、已过期与分组不可用批次）。
// GET /api/v1/admin/users/:id/group-balances
func (h *RedeemHandler) GetAdminUserGroupBalances(c *gin.Context) {
	userID, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || userID <= 0 {
		response.BadRequest(c, "Invalid user ID")
		return
	}

	ledger, err := h.redeemService.GetAdminUserGroupBalances(c.Request.Context(), userID)
	if err != nil {
		response.ErrorFrom(c, err)
		return
	}
	response.Success(c, dto.AdminUserGroupBalancesFromService(ledger, c.GetHeader("Accept-Language")))
}

// AdminGroupBalancesAvailableRequest 是批量查询用户可用分组余额的请求体。
type AdminGroupBalancesAvailableRequest struct {
	UserIDs []int64 `json:"user_ids" binding:"required"`
}

// GetAdminGroupBalancesAvailable 批量汇总给定用户当前可消费的分组余额，供用户列表判断入口显隐。
// POST /api/v1/admin/users/group-balances/available
func (h *RedeemHandler) GetAdminGroupBalancesAvailable(c *gin.Context) {
	var req AdminGroupBalancesAvailableRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "Invalid request: "+err.Error())
		return
	}
	if len(req.UserIDs) == 0 || len(req.UserIDs) > 500 {
		response.BadRequest(c, "user_ids must contain between 1 and 500 IDs")
		return
	}
	userIDs := make([]int64, 0, len(req.UserIDs))
	seen := make(map[int64]struct{}, len(req.UserIDs))
	for _, id := range req.UserIDs {
		if id <= 0 {
			response.BadRequest(c, "user_ids must contain positive integers")
			return
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		userIDs = append(userIDs, id)
	}

	totals, err := h.redeemService.GetAdminGroupBalancesAvailable(c.Request.Context(), userIDs)
	if err != nil {
		response.ErrorFrom(c, err)
		return
	}
	response.Success(c, dto.AdminGroupBalancesAvailableFromService(totals, userIDs))
}

// GetHistory returns the user's redemption history
// GET /api/v1/redeem/history
func (h *RedeemHandler) GetHistory(c *gin.Context) {
	subject, ok := middleware2.GetReadSubjectFromContext(c)
	if !ok {
		response.Unauthorized(c, "User not authenticated")
		return
	}

	// Keep the legacy array response for clients that do not request pagination.
	if c.Request.URL.Query().Has("page") || c.Request.URL.Query().Has("page_size") {
		page, pageSize := 1, 20
		for name, target := range map[string]*int{"page": &page, "page_size": &pageSize} {
			if raw, exists := c.GetQuery(name); exists {
				value, err := strconv.Atoi(raw)
				if err != nil || value < 1 {
					response.BadRequest(c, "Invalid "+name)
					return
				}
				*target = value
			}
		}
		if pageSize > 100 {
			pageSize = 100
		}
		if page-1 > int(^uint(0)>>1)/pageSize {
			response.BadRequest(c, "Invalid page")
			return
		}
		codes, result, err := h.redeemService.GetUserHistoryPaginated(c.Request.Context(), subject.UserID, pagination.PaginationParams{Page: page, PageSize: pageSize})
		if err != nil {
			response.ErrorFrom(c, err)
			return
		}
		out := make([]dto.RedeemCode, 0, len(codes))
		for i := range codes {
			out = append(out, *dto.RedeemCodeFromService(&codes[i]).Localized(c.GetHeader("Accept-Language")))
		}
		response.Paginated(c, out, result.Total, page, pageSize)
		return
	}

	// Default limit is 25
	limit := 25

	codes, err := h.redeemService.GetUserHistory(c.Request.Context(), subject.UserID, limit)
	if err != nil {
		response.ErrorFrom(c, err)
		return
	}

	out := make([]dto.RedeemCode, 0, len(codes))
	for i := range codes {
		out = append(out, *dto.RedeemCodeFromService(&codes[i]).Localized(c.GetHeader("Accept-Language")))
	}
	response.Success(c, out)
}
