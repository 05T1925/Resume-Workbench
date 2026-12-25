"""把 src/ 下的页面、脚本与资源内联成一个可双击打开的 简历工作台.html。

用法：
    python build.py
    node tests/run-tests.js
    python tests/privacy-check.py

公开版约定：
- src/seed.json 是虚构示例，不放任何真实简历。
- 不内联本机绝对路径；BUILT_PATH 留空，移动 HTML 后也可正常使用。
- 照片与图标以 data URL 内联，生成的 HTML 可单独拷走。
- 学校、公司 Logo 不作为内置素材；用户仍可在自己的数据中上传自定义 Logo。
"""
import base64
import json
import pathlib

ROOT = pathlib.Path(__file__).parent
SRC = ROOT / 'src'
ASSETS = SRC / 'assets'
OUT = ROOT / '简历工作台.html'
MODULES = ['core', 'render', 'checks', 'journey', 'prep', 'assist', 'pdf', 'storage', 'app', 'ui-preview', 'ui-assistant', 'ui-files', 'ui-studio', 'ui-journey', 'ui-prep', 'ui-assist', 'main']


def data_url(name, mime):
    return f'data:{mime};base64,' + base64.b64encode((ASSETS / name).read_bytes()).decode('ascii')


def js_literal(value):
    # JSON 是合法的 JS 字面量；转义 </ 防止提前结束 <script>
    return json.dumps(value, ensure_ascii=False).replace('</', '<\\/')


def build(seed_path=SRC / 'seed.json', out=OUT):
    css = (ASSETS / 'asu-base.css').read_text(encoding='utf-8').replace('@import url("../toolbar.css");', '')
    workbench_css = (SRC / 'styles' / 'workbench.css').read_text(encoding='utf-8')
    assets = {
        'photo': data_url('photo.jpg', 'image/jpeg'),
        'logos': {},
        'icons': {k: data_url(f'{k}.svg', 'image/svg+xml') for k in ('phone', 'envelope', 'user', 'star', 'github')},
    }
    seed = json.loads(pathlib.Path(seed_path).read_text(encoding='utf-8'))
    modules = '\n'.join(
        f'/* ===== {name}.js ===== */\n' + (SRC / 'js' / f'{name}.js').read_text(encoding='utf-8')
        for name in MODULES
    )
    if '</script' in modules.lower():
        raise SystemExit('脚本里出现了 </script，会提前结束页面脚本')

    html = (SRC / 'studio.html').read_text(encoding='utf-8')
    replacements = (
        ('/*__WORKBENCH_CSS__*/', workbench_css),
        ('"__ASU_CSS__"', js_literal(css)),
        ('"__ASSETS__"', js_literal(assets)),
        ('"__SEED__"', js_literal(seed)),
        ('"__BUILT_PATH__"', js_literal('')),
        ('/*__MODULES__*/', modules),
    )
    for marker, value in replacements:
        if html.count(marker) != 1:
            raise SystemExit(f'模板缺少标记 {marker}')
        html = html.replace(marker, value)
    out = pathlib.Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding='utf-8')
    return out


if __name__ == '__main__':
    result = build()
    print(f'已生成 {result.name}（{result.stat().st_size // 1024} KB）')
