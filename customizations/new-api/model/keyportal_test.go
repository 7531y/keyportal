package model

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"gorm.io/gorm/schema"
)

func TestKeyPortalLedgerDatabaseMatrix(t *testing.T) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			dsn := os.Getenv("TEST_" + strings.ToUpper(dialect) + "_DSN")
			if dialect != "sqlite" && dsn == "" {
				t.Skip("Real database DSN not configured")
			}
			prefix := "kpcheck_" + strings.ReplaceAll(common.GetUUID(), "-", "")[:12] + "_"
			config := &gorm.Config{NamingStrategy: schema.NamingStrategy{TablePrefix: prefix}, Logger: logger.Default.LogMode(logger.Silent)}
			var db *gorm.DB
			var err error
			switch dialect {
			case "mysql":
				db, err = gorm.Open(mysql.Open(dsn), config)
			case "postgres":
				db, err = gorm.Open(postgres.Open(dsn), config)
			default:
				db, err = gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "ledger.db")), config)
			}
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			sqlDB.SetMaxOpenConns(8)
			oldDB, oldType, oldReady := DB, common.MainDatabaseType(), KPReady.Load()
			DB = db
			common.SetMainDatabaseType(common.DatabaseType(dialect))
			initCol()
			KPReady.Store(true)
			t.Cleanup(func() {
				// This run's unique table prefix prevents touching another test or app DB.
				require.NoError(t, db.Migrator().DropTable(&KPReconciliation{}, &KPUpstreamBinding{}, &KPTask{}, &KPEntry{}, &KPPrice{}, &KPKeyLimit{}, &KPWallet{}, &Token{}, &User{}))
				DB = oldDB
				common.SetMainDatabaseType(oldType)
				initCol()
				KPReady.Store(oldReady)
				_ = sqlDB.Close()
			})
			// Fresh migration and repeat, followed by an upgrade with representative
			// pre-existing native balances/keys that must not be converted.
			require.NoError(t, KPMigrate(db))
			require.NoError(t, KPMigrate(db))
			require.NoError(t, db.AutoMigrate(&User{}, &Token{}))
			legacy := User{Username: "legacy", Password: "unused", Quota: 997000, UsedQuota: 18000, RequestCount: 36, Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: "legacy"}
			require.NoError(t, db.Create(&legacy).Error)
			legacyKey := Token{UserId: legacy.Id, Key: "legacy-secret", RemainQuota: 1234, Status: common.TokenStatusEnabled, ExpiredTime: -1}
			require.NoError(t, db.Create(&legacyKey).Error)
			require.NoError(t, KPMigrate(db))
			require.NoError(t, KPMigrate(db))
			require.NoError(t, db.First(&legacy, legacy.Id).Error)
			require.Equal(t, 997000, legacy.Quota)
			require.NoError(t, db.First(&legacyKey, legacyKey.Id).Error)
			require.Equal(t, 1234, legacyKey.RemainQuota)
			require.Error(t, KPEnable(legacy.Id))
			create := func(name string) (User, Token) {
				u := User{Username: name, Password: "unused", Role: common.RoleCommonUser, Status: common.UserStatusEnabled, AffCode: name}
				require.NoError(t, db.Create(&u).Error)
				require.NoError(t, KPEnable(u.Id))
				k := Token{UserId: u.Id, Key: name + "-credential", Status: common.TokenStatusEnabled, ExpiredTime: -1, ModelLimitsEnabled: true, ModelLimits: KPModels[0]}
				require.NoError(t, db.Create(&k).Error)
				return u, k
			}
			a, keyA := create("prepaid-a")
			b, keyB := create("prepaid-b")
			require.NoError(t, KPCredit(a.Id, 1, "21.000000000001", "test-receipt-a"))
			require.NoError(t, KPCredit(a.Id, 1, "21.000000000001", "test-receipt-a"))
			require.Error(t, KPCredit(a.Id, 1, "22", "test-receipt-a"))
			require.Error(t, KPCredit(b.Id, 1, "21.000000000001", "test-receipt-a"))
			require.Error(t, KPSetKeyLimit(b.Id, keyA.Id, "20"))
			require.NoError(t, KPSetKeyLimit(a.Id, keyA.Id, "21"))
			price := KPPrice{Model: KPModels[0], CostPerMillion: "70", SalePerMillion: "70", ReserveTokens: 150000, Evidence: "Verified provider price fixture"}
			require.NoError(t, KPAddPrice(&price))
			originalPriceID := price.ID
			task, created, err := KPReserve(a.Id, keyA.Id, price.Model, "idempotency-a", "body-a")
			require.NoError(t, err)
			require.True(t, created)
			require.Equal(t, "10.500000000000", task.Hold)
			repeat, fresh, err := KPReserve(a.Id, keyA.Id, price.Model, "idempotency-a", "body-a")
			require.NoError(t, err)
			require.False(t, fresh)
			require.Equal(t, task.ID, repeat.ID)
			_, _, err = KPReserve(a.Id, keyA.Id, price.Model, "idempotency-a", "changed")
			require.Error(t, err)
			require.NoError(t, KPAccept(task.ID, "provider-a"))
			price.SalePerMillion = "80"
			require.NoError(t, KPAddPrice(&price))
			require.NoError(t, KPFinish(task.ID, 108900, "https://example.invalid/video.mp4", "trusted success", false))
			require.NoError(t, KPFinish(task.ID, 108900, "https://example.invalid/video.mp4", "repeat completion", false))
			var stored KPTask
			require.NoError(t, db.First(&stored, "id = ?", task.ID).Error)
			assert.Equal(t, originalPriceID, stored.PriceID)
			assert.Equal(t, "7.623000000000", stored.Charge)
			var w KPWallet
			require.NoError(t, db.First(&w, "user_id = ?", a.Id).Error)
			assert.Equal(t, "13.377000000001", w.Balance)
			assert.Equal(t, "0.000000000000", w.Held)
			require.NoError(t, KPFreeze(a.Id, 1, true))
			require.NoError(t, KPCredit(a.Id, 1, "1", "credit-while-frozen"))
			_, _, err = KPReserve(a.Id, keyA.Id, price.Model, "blocked-freeze", "body-f")
			require.Error(t, err)
			require.NoError(t, KPFreeze(a.Id, 1, false))
			pending, _, err := KPReserve(a.Id, keyA.Id, price.Model, "pending-unknown", "body-u")
			require.NoError(t, err)
			require.NoError(t, KPMarkUncertain(pending.ID, "Network outcome unknown"))
			_, _, err = KPReserve(a.Id, keyA.Id, price.Model, "pending-blocked", "body-u2")
			require.Error(t, err)
			require.Error(t, KPFinish(pending.ID, 0, "", "", true))
			require.NoError(t, KPFinish(pending.ID, 0, "", "Verified not forwarded fixture", true, 1))
			require.NoError(t, KPFinish(pending.ID, 0, "", "Repeated zero charge evidence", true, 1))
			require.NoError(t, db.First(&w, "user_id = ?", a.Id).Error)
			assert.Equal(t, "14.377000000001", w.Balance)
			assert.Equal(t, "0.000000000000", w.Held)
			// Account and Key preauthorization are one DB transaction. Distinct Keys
			// contend for the exact one-request balance using separate SQL connections.
			price.SalePerMillion = "70"
			require.NoError(t, KPAddPrice(&price))
			require.NoError(t, KPCredit(b.Id, 1, "10.5", "test-receipt-b"))
			require.NoError(t, KPSetKeyLimit(b.Id, keyB.Id, "50"))
			other := Token{UserId: b.Id, Key: "other-key", Status: common.TokenStatusEnabled, ExpiredTime: -1}
			require.NoError(t, db.Create(&other).Error)
			require.NoError(t, KPSetKeyLimit(b.Id, other.Id, "50"))
			var wg sync.WaitGroup
			start := make(chan struct{})
			results := make(chan *KPTask, 2)
			for i, k := range []Token{keyB, other} {
				wg.Add(1)
				go func(i int, k Token) {
					defer wg.Done()
					<-start
					task, _, e := KPReserve(b.Id, k.Id, price.Model, fmt.Sprintf("race-request-%d", i), fmt.Sprintf("body-%d", i))
					if e == nil {
						results <- task
					}
				}(i, k)
			}
			close(start)
			wg.Wait()
			close(results)
			require.Len(t, results, 1)
			winning := <-results
			require.NoError(t, KPAccept(winning.ID, "race-provider"))
			require.NoError(t, KPFinish(winning.ID, 108900, "https://example.invalid/result", "success after race", false))
			w = KPWallet{}
			require.NoError(t, db.First(&w, "user_id = ?", b.Id).Error)
			assert.Equal(t, "2.877000000000", w.Balance)
			// Repeat migration over populated tables and verify immutable events.
			// Actual process-restart coverage belongs to the HTTP acceptance run.
			var events int64
			require.NoError(t, db.Model(&KPEntry{}).Where("event_id = ?", "finish:"+winning.ID).Count(&events).Error)
			assert.EqualValues(t, 1, events)
			require.NoError(t, KPMigrate(db))
			require.NoError(t, KPMigrate(db))
			require.NoError(t, db.First(&w, "user_id = ?", b.Id).Error)
			assert.Equal(t, "2.877000000000", w.Balance)
			var native User
			require.NoError(t, db.First(&native, b.Id).Error)
			assert.Equal(t, 0, native.Quota)
			assert.Equal(t, 0, native.UsedQuota)
			exerciseKPReconciliation(t, db, create)
			if dialect == "sqlite" {
				var version string
				require.NoError(t, db.Raw("select sqlite_version()").Scan(&version).Error)
				t.Log("SQLite", version)
			} else {
				var version string
				require.NoError(t, db.Raw("select version()").Scan(&version).Error)
				t.Log(dialect, version)
			}
		})
	}
}

func TestKeyPortalMoneyBoundaries(t *testing.T) {
	for _, value := range []string{"-1", "1e4", "NaN", " 1", "1.0000000000001", "100000000000000000000000000", "01"} {
		_, err := KPAmount(value)
		assert.Error(t, err, value)
	}
	amount, err := KPAmount("0.000000000001")
	require.NoError(t, err)
	text, err := kpFormat(amount)
	require.NoError(t, err)
	assert.Equal(t, "0.000000000001", text)
	_, err = kpFormat(kpMaxMoney.Add(amount))
	require.Error(t, err)
}
