"""Reconcile saved pilot evidence only; no credentials or network calls."""
import json
import sqlite3
from collections import defaultdict
from decimal import Decimal, getcontext
from pathlib import Path

getcontext().prec = 80
root = Path('D:/CodexData/KeyPortal-Public')
output = root / 'test/reconciliation-20261113'
output.mkdir(parents=True, exist_ok=True)
price_evidence = json.loads((root / 'test/provider-prices-20261112.json').read_text(encoding='utf-8'))
rates = {m['model']: Decimal(m['priceCnyPerMillionTokens']) for m in price_evidence['models']}
rows = []
seen = set()

def values(value):
    if isinstance(value, dict):
        for v in value.values():
            yield from values(v)
    elif isinstance(value, list):
        for v in value:
            yield from values(v)
    else:
        yield value

with sqlite3.connect(f'file:{root / "database/keyportal-local.db"}?mode=ro', uri=True) as db:
    db.row_factory = sqlite3.Row
    for run in ['20261112-first-live', '20261112-prepaid-live']:
        folder = root / 'live-pilot' / run
        report = json.loads((folder / 'report.json').read_text(encoding='utf-8'))
        budget = json.loads((folder / 'budget.json').read_text(encoding='utf-8'))
        assert budget['closed'] and len(report['tasks']) == len(budget['attempts'])
        for task, attempt in zip(report['tasks'], budget['attempts'], strict=True):
            raw = json.loads((folder / 'responses' / f'{attempt["sequence"]}.json').read_text(encoding='utf-8'))
            assert task['model'] == attempt['model'] == raw['model']
            assert raw['status'] == task['status'] == 'succeeded'
            assert attempt['upstreamId'] == raw['id'] and raw['id'] not in seen
            seen.add(raw['id'])
            tokens = raw['usage']['total_tokens']
            assert type(tokens) is int and tokens > 0 and tokens == task['usage']['total_tokens']
            cost = rates[task['model']] * tokens / Decimal(1000000)
            row = dict(run=run, localTaskId=task['id'], providerTaskId=raw['id'], userId=task['userId'],
                       model=task['model'], submittedAt=attempt['at'], tokens=tokens,
                       costPerMillion=str(rates[task['model']]), calculatedCostCny=f'{cost:.12f}',
                       providerBilledCny=None, invoiceStatus='awaiting task-level or final invoice evidence')
            if run.endswith('prepaid-live'):
                stored = db.execute('SELECT * FROM kp_tasks WHERE id=?', (task['id'],)).fetchone()
                assert stored and stored['upstream_id'] == raw['id'] and stored['user_id'] == task['userId']
                assert stored['tokens'] == tokens and stored['settled'] and stored['status'] == 'succeeded'
                assert Decimal(stored['charge']) == Decimal(stored['cost']) == cost
                assert Decimal(stored['cost_per_million']) == rates[task['model']]
                row.update(customerChargeCny=stored['charge'], priceVersion=stored['price_id'], ledgerMatched=True)
            else:
                stored = db.execute('SELECT * FROM tasks WHERE task_id=?', (task['id'],)).fetchone()
                assert stored and stored['user_id'] == task['userId'] and stored['status'] == 'SUCCESS'
                identity_values = [stored['task_id']]
                for field in ['data', 'private_data', 'properties']:
                    if stored[field]:
                        identity_values.extend(values(json.loads(stored[field])))
                assert raw['id'] in identity_values, 'Native task/provider identity does not match'
                row.update(customerChargeCny=None, legacyQuota=stored['quota'], ledgerMatched=None)
            rows.append(row)

summary = defaultdict(lambda: {'tasks': 0, 'tokens': 0, 'cost': Decimal(0)})
for row in rows:
    item = summary[row['run']]
    item['tasks'] += 1
    item['tokens'] += row['tokens']
    item['cost'] += Decimal(row['calculatedCostCny'])
totals = {name: dict(tasks=item['tasks'], tokens=item['tokens'], calculatedCostCny=f'{item["cost"]:.12f}') for name, item in summary.items()}
result = dict(passed=True, scope='saved provider usage and historical price reconciliation; invoice is not verified',
              rows=rows, runs=totals, totalTasks=len(rows), totalTokens=sum(r['tokens'] for r in rows),
              calculatedCostCny=f'{sum((Decimal(r["calculatedCostCny"]) for r in rows), Decimal(0)):.12f}')
(output / 'task-reconciliation.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({k: v for k, v in result.items() if k != 'rows'}, ensure_ascii=False))
