"""Verify that the readable customized source matches a reconstructed upstream tree."""
import argparse
import hashlib
import json
from pathlib import Path

project = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser()
parser.add_argument('--source', type=Path, default=project / 'vendor/new-api')
args = parser.parse_args()
paths = json.loads((project / 'backend-files.json').read_text(encoding='utf-8'))
paths += ['web/' + p for p in json.loads((project / 'frontend-files.json').read_text(encoding='utf-8'))]
checked = []
for name in paths:
    assert not Path(name).is_absolute() and '..' not in Path(name).parts
    snapshot = (project / 'customizations/new-api' / name).read_text(encoding='utf-8')
    rebuilt = (args.source / name).read_text(encoding='utf-8')
    if snapshot != rebuilt:
        raise SystemExit('Source snapshot mismatch: ' + name)
    checked.append({'path': name, 'sha256': hashlib.sha256(snapshot.encode()).hexdigest()})
print(json.dumps({'passed': True, 'checkedFiles': len(checked)}, ensure_ascii=False))
