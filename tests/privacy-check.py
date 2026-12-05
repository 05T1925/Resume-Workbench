"""公开仓库隐私检查：python tests/privacy-check.py

公开脚本只包含通用规则。若要精确排查自己的姓名、电话、项目名或本机路径，
在仓库根目录新建 privacy-denylist.txt（每行一项）；该文件已被 Git 忽略。
"""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {'.git', '__pycache__', '.idea', '.vscode'}
BINARY = {'.png', '.jpg', '.jpeg', '.gif', '.pdf', '.zip', '.woff', '.woff2'}
ALLOW_EMAIL = ('@example.com',)
ALLOW_PHONE = {'13800000000'}
RULES = [
    ('本机用户目录', re.compile(r'(?i)\b[A-Za-z]:[\\/](?:Users|Documents and Settings)[\\/][^\\/]+')),
    ('私钥或常见访问令牌', re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bghp_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bsk-[A-Za-z0-9]{20,}')),
    ('非示例邮箱', re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')),
    ('非示例手机号', re.compile(r'(?<!\d)1[3-9]\d{9}(?!\d)')),
]

denylist_path = ROOT / 'privacy-denylist.txt'
deny = []
if denylist_path.exists():
    deny = [line.strip() for line in denylist_path.read_text(encoding='utf-8').splitlines()
            if line.strip() and not line.lstrip().startswith('#')]

hits = []
files = 0
for path in sorted(ROOT.rglob('*')):
    if not path.is_file() or path.suffix.lower() in BINARY:
        continue
    if any(part in SKIP_DIRS for part in path.relative_to(ROOT).parts):
        continue
    if path.name == 'privacy-denylist.txt':
        continue
    try:
        lines = path.read_text(encoding='utf-8').splitlines()
    except UnicodeDecodeError:
        continue
    files += 1
    for lineno, line in enumerate(lines, 1):
        for label, pattern in RULES:
            for match in pattern.finditer(line):
                value = match.group(0)
                if label == '非示例邮箱' and value.lower().endswith(ALLOW_EMAIL):
                    continue
                if label == '非示例手机号' and value in ALLOW_PHONE:
                    continue
                hits.append((path.relative_to(ROOT), lineno, label))
        for label in deny:
            if label in line:
                hits.append((path.relative_to(ROOT), lineno, '本地禁用项'))

if hits:
    for path, lineno, label in hits:
        print(f'FAIL {path}:{lineno}：{label}')
    print(f'\n发现 {len(hits)} 处待处理内容。请移除或替换后再提交。')
    sys.exit(1)

print(f'隐私检查通过：扫描 {files} 个文本文件；本地禁用项 {len(deny)} 项；未发现问题。')
