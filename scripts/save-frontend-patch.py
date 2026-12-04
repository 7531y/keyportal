"""Capture the reviewed frontend changes against the pinned upstream source."""
from pathlib import Path
import difflib
import json

project = Path(__file__).resolve().parent.parent
lock = json.loads((project / 'upstream-lock.json').read_text(encoding='utf-8'))
baseline = Path('D:/CodexData/KeyPortal-Public/cache/source') / ('new-api-' + lock['commit'])
source = project / 'vendor/new-api/web'
paths = json.loads((project / 'frontend-files.json').read_text(encoding='utf-8'))
patch = ''
for name in paths:
    if not name.startswith('src/') or '..' in Path(name).parts:
        raise ValueError('Frontend paths must stay inside web/src')
    original = baseline / 'web' / name
    before = original.read_text(encoding='utf-8').splitlines(keepends=True) if original.exists() else []
    after = (source / name).read_text(encoding='utf-8').splitlines(keepends=True)
    patch += ''.join(difflib.unified_diff(before, after, fromfile='a/web/' + name if before else '/dev/null', tofile='b/web/' + name))
(project / 'patches/zhongshu-frontend.patch').write_text(patch, encoding='utf-8', newline='\n')
print('Saved Zhongshu frontend patch for', len(paths), 'source files.')
