package model

import (
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func exerciseKPReconciliation(t *testing.T, db *gorm.DB, create func(string) (User, Token)) {
	t.Helper()
	u, key := create("reconciliation")
	require.NoError(t, KPCredit(u.Id, 1, "100.000000000001", "reconcile-funding"))
	require.NoError(t, KPSetKeyLimit(u.Id, key.Id, "100"))
	reserve := func(ref string) *KPTask {
		task, _, err := KPReserve(u.Id, key.Id, KPModels[0], ref, ref)
		require.NoError(t, err)
		return task
	}
	command := func(task *KPTask, op, ref string) KPReconcileCommand {
		return KPReconcileCommand{TaskID: task.ID, Operation: op, Reference: ref, Evidence: "Verified synthetic provider record, no external spending"}
	}
	preview := func(cmd KPReconcileCommand) KPReconcileCommand {
		p, err := KPPreviewReconciliation(cmd)
		require.NoError(t, err)
		cmd.ExpectedState = p.State
		return cmd
	}
	apply := func(cmd KPReconcileCommand) *KPReconciliation {
		r, err := KPApplyReconciliation(preview(cmd), 1)
		require.NoError(t, err)
		return r
	}
	wallet := func() KPWallet {
		var w KPWallet
		require.NoError(t, db.First(&w, "user_id = ?", u.Id).Error)
		return w
	}
	first := reserve("reconcile-first")
	hold := command(first, "hold", "reconcile-hold")
	_, err := KPPreviewReconciliation(hold)
	require.Error(t, err, "in-flight submission must not be interrupted")
	require.NoError(t, db.Model(first).Update("created_at", time.Now().Unix()-121).Error)
	apply(hold)
	paid := command(first, "settle", "reconcile-paid")
	paid.Outcome, paid.Charge, paid.Cost, paid.Tokens = "failed", "8", "8", 108900
	_, err = KPPreviewReconciliation(paid)
	require.Error(t, err, "paid record needs provider identity")
	paid.UpstreamID = "reconciliation-provider"
	paid = preview(paid)
	assert.Equal(t, "10.500000000000", wallet().Held, "preview must not mutate")
	tampered := paid
	tampered.Charge, tampered.Cost = "7", "7"
	_, err = KPApplyReconciliation(tampered, 1)
	require.Error(t, err, "a preview must bind the exact financial instruction")
	_, err = KPApplyReconciliation(paid, 0)
	require.Error(t, err)
	// A concurrent credit invalidates the exact review, including a frozen flag change.
	require.NoError(t, KPFreeze(u.Id, 1, true))
	_, err = KPApplyReconciliation(paid, 1)
	require.Error(t, err)
	paid = preview(paid)
	r, err := KPApplyReconciliation(paid, 1)
	require.NoError(t, err)
	assert.Equal(t, "-8.000000000000", r.BalanceDelta)
	assert.Equal(t, "-10.500000000000", r.HeldDelta)
	assert.Equal(t, "92.000000000001", wallet().Balance)
	assert.True(t, wallet().Frozen)
	repeated, err := KPApplyReconciliation(paid, 1)
	require.NoError(t, err)
	assert.Equal(t, r.ID, repeated.ID)
	changed := paid
	changed.Charge, changed.Cost = "7", "7"
	_, err = KPApplyReconciliation(changed, 1)
	require.Error(t, err, "same reference with changed money must not replay")
	adjust := paid
	adjust.Operation, adjust.Reference, adjust.Charge, adjust.Cost = "adjust", "reconcile-refund", "6", "6"
	refund := apply(adjust)
	assert.Equal(t, "2.000000000000", refund.BalanceDelta)
	assert.Equal(t, "0.000000000000", refund.HeldDelta)
	adjust.Reference, adjust.Charge, adjust.Cost = "reconcile-extra", "9", "9"
	assert.Equal(t, "-3.000000000000", apply(adjust).BalanceDelta)
	assert.Equal(t, "91.000000000001", wallet().Balance)
	// Delayed automatic completion cannot overwrite an operator's correction.
	require.NoError(t, KPFinish(first.ID, 108900, "https://example.invalid/late", "late response", false))
	assert.Equal(t, "91.000000000001", wallet().Balance)
	for _, invalid := range []KPReconcileCommand{
		{TaskID: first.ID, Operation: "adjust", Reference: "reconcile-invalid", Evidence: paid.Evidence, Outcome: "failed", Charge: "8", Cost: "9"},
		{TaskID: first.ID, Operation: "adjust", Reference: "reconcile-invalid", Evidence: paid.Evidence, Outcome: "succeeded", Charge: "8", Cost: "8", Tokens: 100},
		{TaskID: first.ID, Operation: "adjust", Reference: "reconcile-invalid", Evidence: paid.Evidence, Outcome: "failed", Charge: "101", Cost: "101"},
		{TaskID: first.ID, Operation: "adjust", Reference: "reconcile-invalid", Evidence: paid.Evidence, Outcome: "failed", Charge: "-1", Cost: "-1"},
	} {
		_, err = KPPreviewReconciliation(invalid)
		require.Error(t, err)
	}
	require.NoError(t, KPFreeze(u.Id, 1, false))
	second := reserve("reconcile-second")
	require.NoError(t, KPMarkUncertain(second.ID, "Lost submission response"))
	bind := command(second, "bind", "reconcile-bind")
	bind.UpstreamID = paid.UpstreamID
	_, err = KPPreviewReconciliation(bind)
	require.Error(t, err, "provider identity cannot be reused")
	bind.UpstreamID = "reconciliation-recovered"
	apply(bind)
	holdSecond := command(second, "hold", "reconcile-stop-poll")
	apply(holdSecond)
	require.Error(t, KPFinish(second.ID, 108900, "https://example.invalid/late", "late response", false))
	assert.Equal(t, "10.500000000000", wallet().Held)
	// Two administrators preview the same state, only one can change the balance.
	cmdA := command(second, "settle", "reconcile-concurrent-a")
	cmdA.Outcome, cmdA.Charge, cmdA.Cost = "failed", "2.000000000001", "2.000000000001"
	cmdA = preview(cmdA)
	cmdB := cmdA
	cmdB.Reference = "reconcile-concurrent-b"
	cmdB = preview(cmdB)
	start := make(chan struct{})
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for _, cmd := range []KPReconcileCommand{cmdA, cmdB} {
		wg.Add(1)
		go func(cmd KPReconcileCommand) {
			defer wg.Done()
			<-start
			_, e := KPApplyReconciliation(cmd, 1)
			results <- e
		}(cmd)
	}
	close(start)
	wg.Wait()
	close(results)
	successes := 0
	for e := range results {
		if e == nil {
			successes++
		}
	}
	require.Equal(t, 1, successes)
	assert.Equal(t, "89.000000000000", wallet().Balance)
	assert.Equal(t, "0.000000000000", wallet().Held)
	var keyState KPKeyLimit
	require.NoError(t, db.First(&keyState, "token_id = ?", key.Id).Error)
	assert.Equal(t, "11.000000000001", keyState.Spent)
	// Upgrade from the original prepaid schema, then repeat with populated data.
	require.NoError(t, db.Migrator().DropTable(&KPUpstreamBinding{}))
	require.NoError(t, KPMigrate(db))
	require.NoError(t, KPMigrate(db))
	var binding KPUpstreamBinding
	require.NoError(t, db.First(&binding, "upstream_id = ?", paid.UpstreamID).Error)
	assert.Equal(t, first.ID, binding.TaskID)
	var audit KPReconciliation
	require.NoError(t, db.First(&audit, r.ID).Error)
	assert.Equal(t, *r, audit, "correction must preserve the original audit")
	assert.Equal(t, "89.000000000000", wallet().Balance)
	// Key limit changes also invalidate previews and excessive billing keeps the hold.
	third := reserve("reconcile-third")
	require.NoError(t, KPMarkUncertain(third.ID, "Synthetic pending"))
	zero := command(third, "settle", "reconcile-zero")
	zero.Outcome, zero.Charge, zero.Cost = "failed", "0", "0"
	zero = preview(zero)
	require.NoError(t, KPSetKeyLimit(u.Id, key.Id, "22"))
	_, err = KPApplyReconciliation(zero, 1)
	require.Error(t, err)
	tooMuch := zero
	tooMuch.Charge, tooMuch.Cost, tooMuch.UpstreamID = "12", "12", "reconcile-limit-provider"
	_, err = KPPreviewReconciliation(tooMuch)
	require.Error(t, err)
	assert.Equal(t, "10.500000000000", wallet().Held)
	apply(zero)
	assert.Equal(t, "0.000000000000", wallet().Held)
}
