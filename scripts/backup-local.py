"""Consistent SQLite backup and restore inspection for the local preview only."""
import json
import shutil
import sqlite3
from decimal import Decimal, getcontext
from datetime import datetime, timezone
from pathlib import Path

root = Path('D:/CodexData/KeyPortal-Public')
getcontext().prec = 80
destination = root / 'backups' / datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
destination.mkdir(parents=True, exist_ok=False)
source = sqlite3.connect(f'file:{root / "database/keyportal-local.db"}?mode=ro', uri=True)
backup = sqlite3.connect(destination / 'keyportal-local.db')
source.backup(backup)
backup.close()
source.close()
shutil.copytree(root / 'secrets', destination / 'secrets')
restore = root / 'test' / f'restored-{destination.name}.db'
shutil.copy2(destination / 'keyportal-local.db', restore)
with sqlite3.connect(restore) as db:
    assert db.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
    tables = ['users', 'tokens', 'tasks', 'logs', 'options']
    ledger_present = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='kp_wallets'").fetchone() is not None
    if ledger_present:
        tables += ['kp_wallets', 'kp_key_limits', 'kp_prices', 'kp_entries', 'kp_tasks']
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='kp_reconciliations'").fetchone():
            tables += ['kp_reconciliations', 'kp_upstream_bindings']
    counts = {table: db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0] for table in tables}
    expectation = json.loads((root / 'test/gateway-report.json').read_text(encoding='utf-8'))['persistence']
    assert db.execute('SELECT quota FROM users WHERE id=?', (expectation['userId'],)).fetchone()[0] == expectation['quota']
    for task_id in expectation['taskIds']:
        assert db.execute('SELECT status FROM tasks WHERE task_id=?', (task_id,)).fetchone()[0] == 'SUCCESS'
    if ledger_present:
        for user_id, balance, held, spent in db.execute('SELECT user_id,balance,held,spent FROM kp_wallets'):
            entries = db.execute('SELECT kind,amount,held_delta FROM kp_entries WHERE user_id=?', (user_id,)).fetchall()
            assert sum((Decimal(e[1]) for e in entries), Decimal(0)) == Decimal(balance)
            assert sum((Decimal(e[2]) for e in entries), Decimal(0)) == Decimal(held)
            assert -sum((Decimal(e[1]) for e in entries if e[0] in ('settle', 'reconcile')), Decimal(0)) == Decimal(spent)
        for token_id, held, spent in db.execute('SELECT token_id,held,spent FROM kp_key_limits'):
            tasks = db.execute('SELECT hold,charge,settled FROM kp_tasks WHERE token_id=?', (token_id,)).fetchall()
            assert sum((Decimal(t[0]) for t in tasks if not t[2]), Decimal(0)) == Decimal(held)
            assert sum((Decimal(t[1]) for t in tasks), Decimal(0)) == Decimal(spent)
        if 'kp_reconciliations' in tables:
            for upstream_id, task_id in db.execute('SELECT upstream_id,task_id FROM kp_upstream_bindings'):
                assert db.execute('SELECT upstream_id FROM kp_tasks WHERE id=?', (task_id,)).fetchone() == (upstream_id,)
            assert db.execute("SELECT COUNT(*) FROM kp_tasks WHERE upstream_id <> ''").fetchone()[0] == counts['kp_upstream_bindings']
            for event, user_id, task_id, actor, delta, held_delta, after_balance, after_held, before_charge, after_charge in db.execute('SELECT event_id,user_id,task_id,actor_id,balance_delta,held_delta,balance_after,held_after,before_charge,after_charge FROM kp_reconciliations'):
                assert db.execute('SELECT user_id,task_id,actor_id,amount,held_delta,balance_after,held_after FROM kp_entries WHERE event_id=?', (event,)).fetchone() == (user_id,task_id,actor,delta,held_delta,after_balance,after_held)
                assert Decimal(before_charge)-Decimal(after_charge) == Decimal(delta)
report = {'passed': True, 'backup': str(destination), 'restoredDatabase': str(restore), 'counts': counts, 'integrity': 'ok', 'expectedQuotaAndTasks': True, 'prepaidWalletAndKeyReconciliation': ledger_present}
(root / 'test/backup-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=False))
