package model

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var kpProviderIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,200}$`)

// A provider result can belong to only one prepaid task, including when an
// administrator recovers an accepted submission whose local response was lost.
type KPUpstreamBinding struct {
	UpstreamID string `gorm:"primaryKey;type:varchar(200)"`
	TaskID     string `gorm:"type:varchar(64);uniqueIndex;not null"`
}

type KPReconciliation struct {
	ID           int64  `json:"id" gorm:"primaryKey"`
	EventID      string `json:"-" gorm:"type:varchar(80);uniqueIndex;not null"`
	Fingerprint  string `json:"-" gorm:"type:varchar(64);not null"`
	Reference    string `json:"reference" gorm:"type:varchar(120);not null"`
	TaskID       string `json:"task_id" gorm:"type:varchar(64);index;not null"`
	UserID       int    `json:"user_id" gorm:"index;not null"`
	ActorID      int    `json:"actor_id"`
	Operation    string `json:"operation" gorm:"type:varchar(16)"`
	UpstreamID   string `json:"upstream_id" gorm:"type:varchar(200)"`
	Evidence     string `json:"evidence" gorm:"type:text"`
	BeforeStatus string `json:"before_status" gorm:"type:varchar(32)"`
	AfterStatus  string `json:"after_status" gorm:"type:varchar(32)"`
	BeforeCharge string `json:"before_charge" gorm:"type:varchar(40)"`
	AfterCharge  string `json:"after_charge" gorm:"type:varchar(40)"`
	BeforeCost   string `json:"before_cost" gorm:"type:varchar(40)"`
	AfterCost    string `json:"after_cost" gorm:"type:varchar(40)"`
	Tokens       int64  `json:"total_tokens"`
	BalanceDelta string `json:"balance_delta" gorm:"type:varchar(40)"`
	HeldDelta    string `json:"held_delta" gorm:"type:varchar(40)"`
	BalanceAfter string `json:"balance_after" gorm:"type:varchar(40)"`
	HeldAfter    string `json:"held_after" gorm:"type:varchar(40)"`
	CreatedAt    int64  `json:"created_at"`
}

type KPReconcileCommand struct {
	TaskID        string `json:"task_id"`
	Operation     string `json:"operation"`
	UpstreamID    string `json:"upstream_id"`
	Outcome       string `json:"outcome"`
	Tokens        int64  `json:"total_tokens"`
	Charge        string `json:"charge_cny"`
	Cost          string `json:"cost_cny"`
	Reference     string `json:"reference"`
	Evidence      string `json:"evidence"`
	ExpectedState string `json:"expected_state"`
}

type KPReconcilePreview struct {
	TaskID        string `json:"task_id"`
	UserID        int    `json:"user_id"`
	Username      string `json:"username"`
	Model         string `json:"model"`
	TokenID       int    `json:"token_id"`
	State         string `json:"expected_state"`
	BeforeStatus  string `json:"before_status"`
	AfterStatus   string `json:"after_status"`
	BeforeCharge  string `json:"before_charge"`
	AfterCharge   string `json:"after_charge"`
	BeforeCost    string `json:"before_cost"`
	AfterCost     string `json:"after_cost"`
	BalanceBefore string `json:"balance_before"`
	BalanceAfter  string `json:"balance_after"`
	HeldBefore    string `json:"held_before"`
	HeldAfter     string `json:"held_after"`
	BalanceDelta  string `json:"balance_delta"`
	HeldDelta     string `json:"held_delta"`
	UpstreamID    string `json:"upstream_id"`
	Frozen        bool   `json:"frozen"`
	TestOnly      bool   `json:"test_only"`
	task          KPTask
	wallet        *KPWallet
	key           KPKeyLimit
}

func kpBindUpstream(tx *gorm.DB, taskID, upstreamID string) error {
	if !kpProviderIDPattern.MatchString(upstreamID) {
		return errors.New("Invalid provider task ID")
	}
	binding := KPUpstreamBinding{UpstreamID: upstreamID, TaskID: taskID}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&binding).Error; err != nil {
		return err
	}
	var stored KPUpstreamBinding
	if err := tx.First(&stored, "upstream_id = ?", upstreamID).Error; err != nil {
		return err
	}
	if stored.TaskID != taskID {
		return errors.New("Provider task is already linked to another local task")
	}
	return nil
}

func kpNormalizeReconcile(cmd *KPReconcileCommand) error {
	if !slices.Contains([]string{"hold", "bind", "settle", "adjust"}, cmd.Operation) || !strings.HasPrefix(cmd.TaskID, "kpt_") || len(cmd.TaskID) > 64 || !kpReferencePattern.MatchString(cmd.Reference) || len(strings.TrimSpace(cmd.Evidence)) < 16 || len(cmd.Evidence) > 1000 {
		return errors.New("Task, operation, stable reference and verified evidence are required")
	}
	if cmd.UpstreamID != "" && !kpProviderIDPattern.MatchString(cmd.UpstreamID) {
		return errors.New("Invalid provider task ID")
	}
	if cmd.Operation == "hold" || cmd.Operation == "bind" {
		// Nonfinancial operations never accept hidden settlement fields.
		if cmd.Charge != "" || cmd.Cost != "" || cmd.Tokens != 0 || cmd.Outcome != "" {
			return errors.New("Binding and hold operations cannot change financial fields")
		}
		return nil
	}
	charge, err := KPAmount(cmd.Charge)
	if err != nil {
		return err
	}
	cost, err := KPAmount(cmd.Cost)
	if err != nil {
		return err
	}
	if cmd.Tokens < 0 || cmd.Tokens > 1000000 || !slices.Contains([]string{"succeeded", "failed"}, cmd.Outcome) {
		return errors.New("Invalid verified usage or outcome")
	}
	cmd.Charge, cmd.Cost = charge.StringFixed(12), cost.StringFixed(12)
	return nil
}

func kpPlanReconciliation(tx *gorm.DB, cmd KPReconcileCommand) (*KPReconcilePreview, error) {
	var task KPTask
	if err := tx.First(&task, "id = ?", cmd.TaskID).Error; err != nil {
		return nil, errors.New("Task not found")
	}
	w, err := kpLockWallet(tx, task.UserID)
	if err != nil {
		return nil, err
	}
	if err = lockForUpdate(tx).First(&task, "id = ?", cmd.TaskID).Error; err != nil {
		return nil, err
	}
	var key KPKeyLimit
	if err = tx.First(&key, "token_id = ? AND user_id = ?", task.TokenID, task.UserID).Error; err != nil {
		return nil, err
	}
	var user User
	if err = tx.First(&user, task.UserID).Error; err != nil {
		return nil, err
	}
	upstreamID := task.UpstreamID
	if cmd.UpstreamID != "" {
		if upstreamID != "" && upstreamID != cmd.UpstreamID {
			return nil, errors.New("An existing provider task link cannot be replaced")
		}
		upstreamID = cmd.UpstreamID
		var binding KPUpstreamBinding
		err = tx.First(&binding, "upstream_id = ?", upstreamID).Error
		if err == nil && binding.TaskID != task.ID {
			return nil, errors.New("Provider task is already linked to another local task")
		}
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, err
		}
	}
	// Hash only material state; polling timestamps alone must not invalidate a
	// review. Wallet revisions also change when another Key or credit is updated.
	intent := cmd
	intent.ExpectedState = ""
	stateBytes, err := common.Marshal([]any{intent, task.ID, task.UserID, task.TokenID, task.Status, task.Settled, task.UpstreamID, task.Tokens, task.Charge, task.Cost, task.Hold, task.PriceID, task.OutputURL, w.Revision, key.Limit, key.Spent, key.Held})
	if err != nil {
		return nil, err
	}
	p := &KPReconcilePreview{TaskID: task.ID, UserID: task.UserID, Username: user.Username, Model: task.Model, TokenID: task.TokenID, State: fmt.Sprintf("%x", sha256.Sum256(stateBytes)), BeforeStatus: task.Status, AfterStatus: task.Status, BeforeCharge: task.Charge, AfterCharge: task.Charge, BeforeCost: task.Cost, AfterCost: task.Cost, BalanceBefore: w.Balance, BalanceAfter: w.Balance, HeldBefore: w.Held, HeldAfter: w.Held, BalanceDelta: "0.000000000000", HeldDelta: "0.000000000000", UpstreamID: upstreamID, Frozen: w.Frozen, TestOnly: w.TestOnly, task: task, wallet: w, key: key}
	staleSubmission := task.Status == "submitting" && task.CreatedAt <= time.Now().Unix()-120
	if cmd.Operation == "hold" {
		if task.Settled || (!staleSubmission && !slices.Contains([]string{"queued", "running", "needs_reconciliation"}, task.Status)) {
			return nil, errors.New("Task cannot enter reconciliation while submission is in flight")
		}
		p.AfterStatus = "needs_reconciliation"
		return p, nil
	}
	if cmd.Operation == "adjust" {
		if !task.Settled {
			return nil, errors.New("Only settled tasks can be adjusted")
		}
	} else if task.Settled || (task.Status != "needs_reconciliation" && !staleSubmission) {
		return nil, errors.New("Task must be awaiting reconciliation")
	}
	if cmd.Operation == "bind" {
		if upstreamID == "" {
			return nil, errors.New("Provider task ID is required")
		}
		p.AfterStatus = "queued"
		return p, nil
	}
	charge, cost := kpDecimal(cmd.Charge), kpDecimal(cmd.Cost)
	if w.TestOnly && !charge.Equal(cost) {
		return nil, errors.New("Internal trial reconciliation must remain at cost")
	}
	if charge.IsPositive() && upstreamID == "" {
		return nil, errors.New("Paid reconciliation requires a verified provider task ID")
	}
	if cmd.Outcome == "succeeded" && (task.OutputURL == "" || cmd.Tokens == 0) {
		return nil, errors.New("A successful video requires an existing verified result and usage")
	}
	delta := charge.Sub(kpDecimal(task.Charge))
	release := decimal.Zero
	if !task.Settled {
		release = kpDecimal(task.Hold)
	}
	w.Balance, err = kpFormat(kpDecimal(w.Balance).Sub(delta))
	if err != nil {
		return nil, errors.New("Insufficient balance for the verified adjustment")
	}
	w.Spent, err = kpFormat(kpDecimal(w.Spent).Add(delta))
	if err != nil {
		return nil, err
	}
	w.Held, err = kpFormat(kpDecimal(w.Held).Sub(release))
	if err != nil {
		return nil, err
	}
	key.Spent, err = kpFormat(kpDecimal(key.Spent).Add(delta))
	if err != nil {
		return nil, err
	}
	key.Held, err = kpFormat(kpDecimal(key.Held).Sub(release))
	if err != nil {
		return nil, err
	}
	if kpDecimal(w.Balance).LessThan(kpDecimal(w.Held)) || (delta.IsPositive() && kpDecimal(key.Spent).Add(kpDecimal(key.Held)).GreaterThan(kpDecimal(key.Limit))) {
		return nil, errors.New("Verified charge exceeds available account funds or Key limit; keep the hold and resolve funding first")
	}
	p.AfterStatus, p.AfterCharge, p.AfterCost = cmd.Outcome, cmd.Charge, cmd.Cost
	p.BalanceAfter, p.HeldAfter = w.Balance, w.Held
	p.BalanceDelta, p.HeldDelta = delta.Neg().StringFixed(12), release.Neg().StringFixed(12)
	p.key = key
	return p, nil
}

func KPPreviewReconciliation(cmd KPReconcileCommand) (*KPReconcilePreview, error) {
	if err := kpNormalizeReconcile(&cmd); err != nil {
		return nil, err
	}
	var result *KPReconcilePreview
	err := DB.Transaction(func(tx *gorm.DB) error { var err error; result, err = kpPlanReconciliation(tx, cmd); return err })
	return result, err
}

func KPApplyReconciliation(cmd KPReconcileCommand, actor int) (*KPReconciliation, error) {
	if actor <= 0 {
		return nil, errors.New("An authenticated administrator is required")
	}
	if err := kpNormalizeReconcile(&cmd); err != nil {
		return nil, err
	}
	if len(cmd.ExpectedState) != 64 {
		return nil, errors.New("Preview the exact reconciliation before confirming it")
	}
	fingerprintInput := cmd
	fingerprintInput.ExpectedState = ""
	encoded, err := common.Marshal(fingerprintInput)
	if err != nil {
		return nil, err
	}
	fingerprint := fmt.Sprintf("%x", sha256.Sum256(encoded))
	event := fmt.Sprintf("reconcile:%x", sha256.Sum256([]byte(cmd.Reference)))
	var result KPReconciliation
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&result, "event_id = ?", event).Error; err == nil {
			if result.Fingerprint != fingerprint {
				return errors.New("Reconciliation reference was used for another operation")
			}
			return nil
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		p, err := kpPlanReconciliation(tx, cmd)
		if err != nil {
			return err
		}
		if p.State != cmd.ExpectedState {
			return errors.New("Account, task or instruction changed after preview; review it again")
		}
		if p.UpstreamID != "" {
			if err = kpBindUpstream(tx, p.TaskID, p.UpstreamID); err != nil {
				return err
			}
		}
		if err = kpSaveWallet(tx, p.wallet); err != nil {
			return err
		}
		task := p.task
		task.UpstreamID, task.Status, task.UpdatedAt = p.UpstreamID, p.AfterStatus, time.Now().Unix()
		task.Reason = "Administrator reconciliation recorded"
		kind := "reconcile_status"
		if cmd.Operation == "settle" || cmd.Operation == "adjust" {
			kind = "reconcile"
			task.Charge, task.Cost, task.Tokens, task.Settled = p.AfterCharge, p.AfterCost, cmd.Tokens, true
			if err = tx.Save(&p.key).Error; err != nil {
				return err
			}
		}
		if err = tx.Save(&task).Error; err != nil {
			return err
		}
		if err = kpEntry(tx, p.wallet, kind, event, p.BalanceDelta, p.HeldDelta, p.TaskID, cmd.Reference, actor); err != nil {
			return err
		}
		result = KPReconciliation{EventID: event, Fingerprint: fingerprint, Reference: cmd.Reference, TaskID: p.TaskID, UserID: p.UserID, ActorID: actor, Operation: cmd.Operation, UpstreamID: p.UpstreamID, Evidence: cmd.Evidence, BeforeStatus: p.BeforeStatus, AfterStatus: p.AfterStatus, BeforeCharge: p.BeforeCharge, AfterCharge: p.AfterCharge, BeforeCost: p.BeforeCost, AfterCost: p.AfterCost, Tokens: task.Tokens, BalanceDelta: p.BalanceDelta, HeldDelta: p.HeldDelta, BalanceAfter: p.BalanceAfter, HeldAfter: p.HeldAfter, CreatedAt: time.Now().Unix()}
		return tx.Create(&result).Error
	})
	return &result, err
}
