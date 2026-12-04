package model

// KeyPortal's opt-in prepaid accounts use this ledger exclusively. Native
// quota remains untouched for legacy/mock accounts and is never mirrored here.
// Decimal strings retain NUMERIC(38,12) semantics on SQLite as well as the
// server databases; arithmetic never passes through an IEEE-754 value.
import (
	"crypto/sha256"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

var KPReady atomic.Bool
var kpMoneyPattern = regexp.MustCompile(`^(0|[1-9][0-9]{0,25})(\.[0-9]{1,12})?$`)
var kpReferencePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:/-]{7,119}$`)
var kpMaxMoney = decimal.RequireFromString("99999999999999999999999999.999999999999")
var KPModels = []string{"cdance2.5-0807", "cdance2.0-0807", "cdance2.0-fast-0807", "cdance2.0-mini-0807"}
var ErrKPConflict = errors.New("Concurrent ledger update; retry with the same reference")

type KPWallet struct {
	UserID   int    `json:"user_id" gorm:"primaryKey;autoIncrement:false"`
	Balance  string `json:"balance" gorm:"type:varchar(40);not null"`
	Held     string `json:"held" gorm:"type:varchar(40);not null"`
	Spent    string `json:"spent" gorm:"type:varchar(40);not null"`
	Frozen   bool   `json:"frozen"`
	TestOnly bool   `json:"test_only"`
	Revision int64  `json:"-"`
}
type KPKeyLimit struct {
	TokenID int    `json:"token_id" gorm:"primaryKey;autoIncrement:false"`
	UserID  int    `json:"user_id" gorm:"index;not null"`
	Limit   string `json:"limit" gorm:"type:varchar(40);not null"`
	Held    string `json:"held" gorm:"type:varchar(40);not null"`
	Spent   string `json:"spent" gorm:"type:varchar(40);not null"`
}
type KPPrice struct {
	ID             int    `json:"id" gorm:"primaryKey"`
	Model          string `json:"model" gorm:"type:varchar(100);index;not null"`
	CostPerMillion string `json:"cost_per_million" gorm:"type:varchar(40);not null"`
	SalePerMillion string `json:"sale_per_million" gorm:"type:varchar(40);not null"`
	ReserveTokens  int64  `json:"reserve_tokens"`
	Evidence       string `json:"evidence" gorm:"type:text"`
	CreatedAt      int64  `json:"created_at"`
	ActorID        int    `json:"actor_id"`
}
type KPEntry struct {
	ID           int64  `json:"id" gorm:"primaryKey"`
	EventID      string `json:"event_id" gorm:"type:varchar(80);uniqueIndex;not null"`
	UserID       int    `json:"user_id" gorm:"index;not null"`
	Kind         string `json:"kind" gorm:"type:varchar(32)"`
	Amount       string `json:"amount" gorm:"type:varchar(40)"`
	HeldDelta    string `json:"held_delta" gorm:"type:varchar(40)"`
	BalanceAfter string `json:"balance_after" gorm:"type:varchar(40)"`
	HeldAfter    string `json:"held_after" gorm:"type:varchar(40)"`
	TaskID       string `json:"task_id" gorm:"type:varchar(64);index"`
	Reference    string `json:"reference" gorm:"type:varchar(160)"`
	ActorID      int    `json:"actor_id"`
	CreatedAt    int64  `json:"created_at" gorm:"index"`
}
type KPTask struct {
	ID             string `json:"id" gorm:"primaryKey;type:varchar(64)"`
	UserID         int    `json:"user_id" gorm:"index;not null"`
	TokenID        int    `json:"token_id"`
	RequestKey     string `json:"-" gorm:"type:varchar(64);uniqueIndex;not null"`
	BodyHash       string `json:"-" gorm:"type:varchar(64)"`
	Model          string `json:"model" gorm:"type:varchar(100)"`
	PriceID        int    `json:"price_id"`
	CostPerMillion string `json:"cost_per_million" gorm:"type:varchar(40)"`
	SalePerMillion string `json:"sale_per_million" gorm:"type:varchar(40)"`
	ReserveTokens  int64  `json:"reserve_tokens"`
	Hold           string `json:"hold" gorm:"type:varchar(40)"`
	Charge         string `json:"charge" gorm:"type:varchar(40)"`
	Cost           string `json:"cost" gorm:"type:varchar(40)"`
	Tokens         int64  `json:"total_tokens"`
	Status         string `json:"status" gorm:"type:varchar(32);index"`
	Settled        bool   `json:"settled"`
	UpstreamID     string `json:"-" gorm:"type:varchar(200)"`
	OutputURL      string `json:"video_url,omitempty" gorm:"type:text"`
	Reason         string `json:"reason" gorm:"type:varchar(240)"`
	CreatedAt      int64  `json:"created_at" gorm:"index"`
	UpdatedAt      int64  `json:"updated_at"`
}

func KPMigrate(db *gorm.DB) error {
	if err := db.AutoMigrate(&KPWallet{}, &KPKeyLimit{}, &KPPrice{}, &KPEntry{}, &KPTask{}, &KPUpstreamBinding{}, &KPReconciliation{}); err != nil {
		return err
	}
	var tasks []KPTask
	if err := db.Where("upstream_id <> ?", "").Find(&tasks).Error; err != nil {
		return err
	}
	return db.Transaction(func(tx *gorm.DB) error {
		for _, task := range tasks {
			if err := kpBindUpstream(tx, task.ID, task.UpstreamID); err != nil {
				return err
			}
		}
		return nil
	})
}
func KPAmount(s string) (decimal.Decimal, error) {
	if !kpMoneyPattern.MatchString(s) {
		return decimal.Zero, errors.New("Amount must be a nonnegative decimal string with at most 12 decimal places")
	}
	d, err := decimal.NewFromString(s)
	if err != nil || d.GreaterThan(kpMaxMoney) {
		return decimal.Zero, errors.New("Amount out of range")
	}
	return d, nil
}
func kpFormat(d decimal.Decimal) (string, error) {
	if d.IsNegative() || d.GreaterThan(kpMaxMoney) || !d.Equal(d.Truncate(12)) {
		return "", errors.New("Ledger amount out of range")
	}
	return d.StringFixed(12), nil
}
func kpDecimal(s string) decimal.Decimal { return decimal.RequireFromString(s) }
func KPAvailable(w KPWallet) string {
	return kpDecimal(w.Balance).Sub(kpDecimal(w.Held)).StringFixed(12)
}
func KPIsPrepaid(userID int) (bool, error) {
	if !KPReady.Load() {
		return false, nil
	}
	var count int64
	err := DB.Model(&KPWallet{}).Where("user_id = ?", userID).Count(&count).Error
	return count > 0, err
}
func KPEnable(userID int) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		var user User
		if err := lockForUpdate(tx).First(&user, userID).Error; err != nil {
			return err
		}
		var existing KPWallet
		if err := tx.First(&existing, "user_id = ?", userID).Error; err == nil {
			return nil
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		// Explicit activation only: never silently convert an existing wallet.
		if user.Role != common.RoleCommonUser || user.Quota != 0 || user.UsedQuota != 0 || user.RequestCount != 0 {
			return errors.New("Prepaid activation requires a new empty customer account")
		}
		return tx.Create(&KPWallet{UserID: userID, Balance: "0.000000000000", Held: "0.000000000000", Spent: "0.000000000000", TestOnly: true}).Error
	})
}
func kpLockWallet(tx *gorm.DB, userID int) (*KPWallet, error) {
	var w KPWallet
	if err := lockForUpdate(tx).First(&w, "user_id = ?", userID).Error; err != nil {
		return nil, err
	}
	return &w, nil
}
func kpSaveWallet(tx *gorm.DB, w *KPWallet) error {
	// Optimistic revision additionally protects SQLite, which has no FOR UPDATE.
	result := tx.Model(&KPWallet{}).Where("user_id = ? AND revision = ?", w.UserID, w.Revision).Updates(map[string]any{"balance": w.Balance, "held": w.Held, "spent": w.Spent, "frozen": w.Frozen, "revision": w.Revision + 1})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrKPConflict
	}
	w.Revision++
	return nil
}
func kpEntry(tx *gorm.DB, w *KPWallet, kind, event, amount, held, task, reference string, actor int) error {
	return tx.Create(&KPEntry{EventID: event, UserID: w.UserID, Kind: kind, Amount: amount, HeldDelta: held, BalanceAfter: w.Balance, HeldAfter: w.Held, TaskID: task, Reference: reference, ActorID: actor, CreatedAt: time.Now().Unix()}).Error
}
func KPCredit(userID, actor int, amount, reference string) error {
	value, err := KPAmount(amount)
	if err != nil {
		return err
	}
	if !value.IsPositive() {
		return errors.New("Credit must be positive")
	}
	if !kpReferencePattern.MatchString(reference) {
		return errors.New("A stable receipt reference of 8 to 120 ASCII characters is required")
	}
	event := fmt.Sprintf("credit:%x", sha256.Sum256([]byte(reference)))
	return DB.Transaction(func(tx *gorm.DB) error {
		w, err := kpLockWallet(tx, userID)
		if err != nil {
			return err
		}
		var old KPEntry
		if err = tx.First(&old, "event_id = ?", event).Error; err == nil {
			if old.UserID != userID || old.Amount != value.StringFixed(12) {
				return errors.New("Receipt reference already belongs to a different credit")
			}
			return nil
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		w.Balance, err = kpFormat(kpDecimal(w.Balance).Add(value))
		if err != nil {
			return err
		}
		if err = kpSaveWallet(tx, w); err != nil {
			return err
		}
		return kpEntry(tx, w, "test_credit", event, value.StringFixed(12), "0.000000000000", "", reference, actor)
	})
}
func KPFreeze(userID, actor int, frozen bool) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		w, err := kpLockWallet(tx, userID)
		if err != nil {
			return err
		}
		if w.Frozen == frozen {
			return nil
		}
		w.Frozen = frozen
		if err = kpSaveWallet(tx, w); err != nil {
			return err
		}
		return kpEntry(tx, w, "freeze", "freeze:"+uuid.NewString(), "0.000000000000", "0.000000000000", "", fmt.Sprintf("frozen=%t", frozen), actor)
	})
}
func KPSetKeyLimit(userID, tokenID int, limit string) error {
	value, err := KPAmount(limit)
	if err != nil {
		return err
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		w, err := kpLockWallet(tx, userID)
		if err != nil {
			return err
		}
		var token Token
		if err = tx.First(&token, "id = ? AND user_id = ?", tokenID, userID).Error; err != nil {
			return err
		}
		var k KPKeyLimit
		err = tx.First(&k, "token_id = ? AND user_id = ?", tokenID, userID).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			k = KPKeyLimit{TokenID: tokenID, UserID: userID, Held: "0.000000000000", Spent: "0.000000000000"}
		} else if err != nil {
			return err
		}
		if value.LessThan(kpDecimal(k.Held).Add(kpDecimal(k.Spent))) {
			return errors.New("Key limit cannot be below spent plus reserved funds")
		}
		k.Limit = value.StringFixed(12)
		if err = kpSaveWallet(tx, w); err != nil {
			return err
		}
		return tx.Save(&k).Error
	})
}
func KPAddPrice(p *KPPrice) error {
	found := false
	for _, name := range KPModels {
		if p.Model == name {
			found = true
		}
	}
	cost, err := KPAmount(p.CostPerMillion)
	if err != nil {
		return err
	}
	sale, err := KPAmount(p.SalePerMillion)
	if err != nil {
		return err
	}
	if !cost.Equal(cost.Truncate(6)) || !sale.Equal(sale.Truncate(6)) {
		return errors.New("Per-million prices support at most 6 fractional places so each token remains exact at 12-place precision")
	}
	if !found || !cost.IsPositive() || !sale.IsPositive() || p.ReserveTokens < 108900 || p.ReserveTokens > 1000000 || len(strings.TrimSpace(p.Evidence)) < 8 || len(p.Evidence) > 1000 {
		return errors.New("Invalid price or missing price evidence")
	}
	p.ID = 0
	p.CostPerMillion = cost.StringFixed(12)
	p.SalePerMillion = sale.StringFixed(12)
	p.CreatedAt = time.Now().Unix()
	return DB.Create(p).Error
}
func KPReserve(userID, tokenID int, modelName, reference, bodyHash string) (*KPTask, bool, error) {
	if !kpReferencePattern.MatchString(reference) {
		return nil, false, errors.New("Idempotency-Key must contain 8 to 120 ASCII reference characters")
	}
	requestKey := fmt.Sprintf("%x", sha256.Sum256([]byte(fmt.Sprintf("%d:%s", userID, reference))))
	var result KPTask
	created := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		w, err := kpLockWallet(tx, userID)
		if err != nil {
			return err
		}
		if err = tx.First(&result, "request_key = ?", requestKey).Error; err == nil {
			if result.BodyHash != bodyHash || result.TokenID != tokenID {
				return errors.New("Idempotency-Key was used for another request")
			}
			return nil
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		var user User
		if err = tx.First(&user, userID).Error; err != nil {
			return err
		}
		if w.Frozen || user.Status != common.UserStatusEnabled {
			return errors.New("Prepaid account is frozen")
		}
		var unresolved int64
		if err = tx.Model(&KPTask{}).Where("user_id = ? AND status IN ?", userID, []string{"submitting", "needs_reconciliation"}).Count(&unresolved).Error; err != nil {
			return err
		}
		if unresolved > 0 {
			return errors.New("An earlier request needs reconciliation")
		}
		var token Token
		if err = tx.First(&token, "id = ? AND user_id = ?", tokenID, userID).Error; err != nil {
			return err
		}
		if token.Status != common.TokenStatusEnabled && token.Status != common.TokenStatusExhausted {
			return errors.New("Key is not active")
		}
		if token.ExpiredTime != -1 && token.ExpiredTime <= time.Now().Unix() {
			return errors.New("Key has expired")
		}
		if token.ModelLimitsEnabled && !token.GetModelLimitsMap()[modelName] {
			return errors.New("Model is not permitted for this Key")
		}
		var k KPKeyLimit
		if err = tx.First(&k, "token_id = ? AND user_id = ?", tokenID, userID).Error; err != nil {
			return errors.New("Set a CNY limit for this Key before calling the API")
		}
		var p KPPrice
		if err = tx.Where("model = ?", modelName).Order("id desc").First(&p).Error; err != nil {
			return errors.New("Model has no configured price")
		}
		hold := kpDecimal(p.SalePerMillion).Mul(decimal.NewFromInt(p.ReserveTokens)).Div(decimal.NewFromInt(1000000))
		holdText, err := kpFormat(hold)
		if err != nil {
			return err
		}
		if kpDecimal(w.Balance).Sub(kpDecimal(w.Held)).LessThan(hold) {
			return errors.New("Insufficient prepaid balance")
		}
		if kpDecimal(k.Limit).Sub(kpDecimal(k.Spent)).Sub(kpDecimal(k.Held)).LessThan(hold) {
			return errors.New("Key CNY limit exceeded")
		}
		w.Held, err = kpFormat(kpDecimal(w.Held).Add(hold))
		if err != nil {
			return err
		}
		k.Held, err = kpFormat(kpDecimal(k.Held).Add(hold))
		if err != nil {
			return err
		}
		if err = kpSaveWallet(tx, w); err != nil {
			return err
		}
		if err = tx.Save(&k).Error; err != nil {
			return err
		}
		result = KPTask{ID: "kpt_" + strings.ReplaceAll(uuid.NewString(), "-", ""), UserID: userID, TokenID: tokenID, RequestKey: requestKey, BodyHash: bodyHash, Model: modelName, PriceID: p.ID, CostPerMillion: p.CostPerMillion, SalePerMillion: p.SalePerMillion, ReserveTokens: p.ReserveTokens, Hold: holdText, Charge: "0.000000000000", Cost: "0.000000000000", Status: "submitting", CreatedAt: time.Now().Unix(), UpdatedAt: time.Now().Unix()}
		if err = tx.Create(&result).Error; err != nil {
			return err
		}
		if err = kpEntry(tx, w, "reserve", "reserve:"+result.ID, "0.000000000000", holdText, result.ID, "", 0); err != nil {
			return err
		}
		created = true
		return nil
	})
	return &result, created, err
}
func KPAccept(id, upstreamID string) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		if err := kpBindUpstream(tx, id, upstreamID); err != nil {
			return err
		}
		r := tx.Model(&KPTask{}).Where("id = ? AND status = ? AND settled = ?", id, "submitting", false).Updates(map[string]any{"upstream_id": upstreamID, "status": "queued", "updated_at": time.Now().Unix()})
		if r.Error != nil {
			return r.Error
		}
		if r.RowsAffected != 1 {
			return ErrKPConflict
		}
		return nil
	})
}
func KPMarkUncertain(id, reason string) error {
	return DB.Model(&KPTask{}).Where("id = ? AND settled = ?", id, false).Updates(map[string]any{"status": "needs_reconciliation", "reason": reason, "updated_at": time.Now().Unix()}).Error
}

// Zero-cost release requires explicit evidence (e.g. the local budget bridge
// rejected before forwarding). Upstream failures alone are NOT that evidence.
func KPFinish(taskID string, tokens int64, outputURL, evidence string, zeroCost bool, actors ...int) error {
	var snapshot KPTask
	if err := DB.First(&snapshot, "id = ?", taskID).Error; err != nil {
		return err
	}
	if zeroCost && len(strings.TrimSpace(evidence)) < 8 {
		return errors.New("Verified zero-cost evidence is required")
	}
	if !zeroCost && (tokens <= 0 || tokens > snapshot.ReserveTokens) {
		return KPMarkUncertain(taskID, "Usage absent or exceeds reserved bound; reconcile before release")
	}
	return DB.Transaction(func(tx *gorm.DB) error {
		w, err := kpLockWallet(tx, snapshot.UserID)
		if err != nil {
			return err
		}
		var task KPTask
		if err = lockForUpdate(tx).First(&task, "id = ?", taskID).Error; err != nil {
			return err
		}
		if task.Settled {
			return nil
		}
		if !zeroCost && task.Status == "needs_reconciliation" {
			return errors.New("Automatic settlement is paused for reconciliation")
		}
		var k KPKeyLimit
		if err = tx.First(&k, "token_id = ?", task.TokenID).Error; err != nil {
			return err
		}
		charge, cost := decimal.Zero, decimal.Zero
		status, kind := "failed", "release"
		if !zeroCost {
			charge = kpDecimal(task.SalePerMillion).Mul(decimal.NewFromInt(tokens)).Div(decimal.NewFromInt(1000000))
			cost = kpDecimal(task.CostPerMillion).Mul(decimal.NewFromInt(tokens)).Div(decimal.NewFromInt(1000000))
			status, kind = "succeeded", "settle"
		}
		task.Charge, err = kpFormat(charge)
		if err != nil {
			return err
		}
		task.Cost, err = kpFormat(cost)
		if err != nil {
			return err
		}
		w.Balance, err = kpFormat(kpDecimal(w.Balance).Sub(charge))
		if err != nil {
			return err
		}
		w.Spent, err = kpFormat(kpDecimal(w.Spent).Add(charge))
		if err != nil {
			return err
		}
		w.Held, err = kpFormat(kpDecimal(w.Held).Sub(kpDecimal(task.Hold)))
		if err != nil {
			return err
		}
		k.Spent, err = kpFormat(kpDecimal(k.Spent).Add(charge))
		if err != nil {
			return err
		}
		k.Held, err = kpFormat(kpDecimal(k.Held).Sub(kpDecimal(task.Hold)))
		if err != nil {
			return err
		}
		task.Tokens = tokens
		task.Status = status
		task.Settled = true
		task.OutputURL = outputURL
		task.Reason = evidence
		task.UpdatedAt = time.Now().Unix()
		if err = kpSaveWallet(tx, w); err != nil {
			return err
		}
		if err = tx.Save(&k).Error; err != nil {
			return err
		}
		if err = tx.Save(&task).Error; err != nil {
			return err
		}
		actor := 0
		if len(actors) > 0 {
			actor = actors[0]
		}
		return kpEntry(tx, w, kind, "finish:"+task.ID, charge.Neg().StringFixed(12), kpDecimal(task.Hold).Neg().StringFixed(12), task.ID, evidence, actor)
	})
}
