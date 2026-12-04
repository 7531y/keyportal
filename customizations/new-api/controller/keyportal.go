package controller

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

func kpError(c *gin.Context, status int, err error) {
	c.AbortWithStatusJSON(status, gin.H{"success": false, "message": err.Error(), "error": gin.H{"code": "keyportal_rejected", "message": err.Error()}})
}

// KPRelay is only inserted after the existing API-key authentication chain.
// Native accounts continue through the original plugin handler unchanged.
func KPRelay(c *gin.Context) {
	if !c.GetBool("keyportal_prepaid") {
		c.Next()
		return
	}
	c.Abort()
	userID, tokenID := c.GetInt("id"), c.GetInt("token_id")
	if c.Request.Method == http.MethodGet {
		id := strings.TrimPrefix(c.Request.URL.Path, "/v1/contents/generations/tasks/")
		var task model.KPTask
		if err := model.DB.First(&task, "id = ? AND user_id = ?", id, userID).Error; err != nil {
			kpError(c, 404, errors.New("Task not found"))
			return
		}
		result := gin.H{"id": task.ID, "model": task.Model, "status": task.Status, "created_at": task.CreatedAt, "duration": 5, "resolution": "720p", "ratio": "16:9", "generate_audio": false, "billing": gin.H{"status": task.Status, "reserved_cny": task.Hold, "charge_cny": task.Charge, "price_version": task.PriceID}}
		if task.Status == "succeeded" {
			result["content"] = gin.H{"video_url": task.OutputURL}
			result["usage"] = gin.H{"total_tokens": task.Tokens, "completion_tokens": task.Tokens}
		}
		if task.Status == "needs_reconciliation" {
			result["message"] = "Task needs reconciliation; do not resubmit with a new Idempotency-Key"
		}
		c.JSON(200, result)
		return
	}
	raw, err := io.ReadAll(io.LimitReader(c.Request.Body, 8193))
	if err != nil || len(raw) > 8192 {
		kpError(c, 400, errors.New("Video request exceeds size limit"))
		return
	}
	request, body, err := service.KPValidateVideo(raw)
	if err != nil {
		kpError(c, 400, err)
		return
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(body))
	task, created, err := model.KPReserve(userID, tokenID, request.Model, c.GetHeader("Idempotency-Key"), digest)
	if err != nil {
		kpError(c, 409, err)
		return
	}
	if created {
		service.KPSubmit(task, body)
	}
	// Return the durable local identifier even if upstream acceptance is unknown.
	c.JSON(200, gin.H{"id": task.ID})
}

func KPGetSelf(c *gin.Context) { kpAccountView(c, c.GetInt("id")) }
func KPGetAccount(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		kpError(c, 400, errors.New("Invalid customer ID"))
		return
	}
	kpAccountView(c, id)
}
func kpAccountView(c *gin.Context, userID int) {
	var wallet model.KPWallet
	err := model.DB.First(&wallet, "user_id = ?", userID).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		c.JSON(200, gin.H{"success": true, "data": gin.H{"enabled": false}})
		return
	}
	if err != nil {
		kpError(c, 500, errors.New("Unable to read prepaid account"))
		return
	}
	prices := []model.KPPrice{}
	if err = model.DB.Order("id desc").Find(&prices).Error; err != nil {
		kpError(c, 500, errors.New("Unable to read prices"))
		return
	}
	current := []gin.H{}
	seen := map[string]bool{}
	for _, p := range prices {
		if !seen[p.Model] {
			current = append(current, gin.H{"id": p.ID, "model": p.Model, "sale_per_million": p.SalePerMillion, "reserve_tokens": p.ReserveTokens, "created_at": p.CreatedAt})
			seen[p.Model] = true
		}
	}
	entries := []model.KPEntry{}
	query := model.DB.Where("user_id = ?", userID)
	month := c.Query("month")
	if month != "" {
		local := time.FixedZone("Asia/Shanghai", 8*60*60)
		start, parseErr := time.ParseInLocation("2006-01", month, local)
		if parseErr != nil || start.Format("2006-01") != month {
			kpError(c, 400, errors.New("Month must be YYYY-MM"))
			return
		}
		query = query.Where("created_at >= ? AND created_at < ?", start.Unix(), start.AddDate(0, 1, 0).Unix())
	}
	// Bound the interactive list; monthly totals are computed over all entries.
	var all []model.KPEntry
	if err = query.Order("id desc").Find(&all).Error; err != nil {
		kpError(c, 500, errors.New("Unable to read ledger"))
		return
	}
	credit, spent := decimal.Zero, decimal.Zero
	for i, e := range all {
		if i < 200 {
			entries = append(entries, e)
		}
		d, parseErr := decimal.NewFromString(e.Amount)
		if parseErr != nil {
			kpError(c, 500, errors.New("Invalid ledger data"))
			return
		}
		if e.Kind == "test_credit" {
			credit = credit.Add(d)
		}
		if e.Kind == "settle" || e.Kind == "reconcile" {
			spent = spent.Sub(d)
		}
	}
	tasks := []model.KPTask{}
	if err = model.DB.Where("user_id = ?", userID).Order("created_at desc").Limit(100).Find(&tasks).Error; err != nil {
		kpError(c, 500, errors.New("Unable to read tasks"))
		return
	}
	for i := range tasks {
		tasks[i].Cost = ""
		tasks[i].CostPerMillion = ""
	}
	limits := []model.KPKeyLimit{}
	if err = model.DB.Where("user_id = ?", userID).Find(&limits).Error; err != nil {
		kpError(c, 500, errors.New("Unable to read Key limits"))
		return
	}
	c.JSON(200, gin.H{"success": true, "data": gin.H{"enabled": true, "wallet": wallet, "available": model.KPAvailable(wallet), "prices": current, "entries": entries, "entry_count": len(all), "tasks": tasks, "key_limits": limits, "month": month, "period_credit": credit.StringFixed(12), "period_spent": spent.StringFixed(12)}})
}
func KPAdminAccounts(c *gin.Context) {
	var rows []struct {
		UserID      int    `json:"user_id"`
		Username    string `json:"username"`
		DisplayName string `json:"display_name"`
		Balance     string `json:"balance"`
		Held        string `json:"held"`
		Frozen      bool   `json:"frozen"`
	}
	err := model.DB.Table("kp_wallets").Select("kp_wallets.user_id, users.username, users.display_name, kp_wallets.balance, kp_wallets.held, kp_wallets.frozen").Joins("JOIN users ON users.id = kp_wallets.user_id").Order("kp_wallets.user_id").Scan(&rows).Error
	if err != nil {
		kpError(c, 500, errors.New("Unable to read prepaid customers"))
		return
	}
	c.JSON(200, gin.H{"success": true, "data": rows})
}
func KPAdminEnable(c *gin.Context) {
	var body struct {
		UserID int `json:"user_id"`
	}
	if c.ShouldBindJSON(&body) != nil || body.UserID <= 0 {
		kpError(c, 400, errors.New("Invalid customer ID"))
		return
	}
	if err := model.KPEnable(body.UserID); err != nil {
		kpError(c, 409, err)
		return
	}
	c.JSON(200, gin.H{"success": true})
}
func KPAdminCredit(c *gin.Context) {
	var body struct {
		UserID    int    `json:"user_id"`
		Amount    string `json:"amount"`
		Reference string `json:"reference"`
	}
	if c.ShouldBindJSON(&body) != nil {
		kpError(c, 400, errors.New("Invalid credit request"))
		return
	}
	if err := model.KPCredit(body.UserID, c.GetInt("id"), body.Amount, body.Reference); err != nil {
		kpError(c, 409, err)
		return
	}
	c.JSON(200, gin.H{"success": true})
}
func KPAdminFreeze(c *gin.Context) {
	var body struct {
		UserID int   `json:"user_id"`
		Frozen *bool `json:"frozen"`
	}
	if c.ShouldBindJSON(&body) != nil || body.Frozen == nil {
		kpError(c, 400, errors.New("Invalid freeze request"))
		return
	}
	if err := model.KPFreeze(body.UserID, c.GetInt("id"), *body.Frozen); err != nil {
		kpError(c, 409, err)
		return
	}
	c.JSON(200, gin.H{"success": true})
}
func KPUpdateKeyLimit(c *gin.Context) {
	var body struct {
		TokenID int    `json:"token_id"`
		Limit   string `json:"limit"`
	}
	if c.ShouldBindJSON(&body) != nil {
		kpError(c, 400, errors.New("Invalid Key limit"))
		return
	}
	if err := model.KPSetKeyLimit(c.GetInt("id"), body.TokenID, body.Limit); err != nil {
		kpError(c, 409, err)
		return
	}
	c.JSON(200, gin.H{"success": true})
}
func KPAdminPrice(c *gin.Context) {
	var p model.KPPrice
	if c.ShouldBindJSON(&p) != nil {
		kpError(c, 400, errors.New("Invalid price"))
		return
	}
	p.ActorID = c.GetInt("id")
	if err := model.KPAddPrice(&p); err != nil {
		kpError(c, 400, err)
		return
	}
	c.JSON(200, gin.H{"success": true, "data": p})
}
func KPAdminRelease(c *gin.Context) {
	kpError(c, http.StatusGone, errors.New("Use reconciliation preview and confirmation for manual releases"))
}
