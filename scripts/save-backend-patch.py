"""Capture the prepaid integration against the pinned source plus listener fix."""
import difflib
import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
lock = json.loads((root / 'upstream-lock.json').read_text(encoding='utf-8'))
baseline = Path('D:/CodexData/KeyPortal-Public/cache/source') / ('new-api-' + lock['commit'])
source = root / 'vendor/new-api'
paths = json.loads((root / 'backend-files.json').read_text(encoding='utf-8'))
patch = ''
for name in paths:
    if Path(name).is_absolute() or '..' in Path(name).parts:
        raise ValueError('Invalid source path')
    original = baseline / name
    before = original.read_text(encoding='utf-8') if original.exists() else ''
    if name == 'main.go':
        before = before.replace('Addr:    ":" + port,', 'Addr:    "127.0.0.1:" + port,')
    after = (source / name).read_text(encoding='utf-8')
    patch += ''.join(difflib.unified_diff(before.splitlines(keepends=True), after.splitlines(keepends=True), fromfile='a/'+name if before else '/dev/null', tofile='b/'+name))
(root / 'patches/prepaid-ledger.patch').write_text(patch,encoding='utf-8',newline='\n')
print('Saved prepaid backend patch for',len(paths),'files.')
