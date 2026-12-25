"""一站式本地质量门禁：python3 tests/verify.py

依次执行：
1. 单文件构建（build.py）
2. 隐私与敏感信息扫描（tests/privacy-check.py）
3. HTML / JS 静态完整性审计（重复 ID、未定义 data-cmd、未替换占位符、</script 泄漏）
4. 全模块 + 最终内联产物 JS 语法检查（自动选用 Node.js 或 macOS JavaScriptCore）
5. 核心单元测试回归（tests/run-tests.js）
"""
from collections import Counter
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'src'
OUT = ROOT / '简历工作台.html'
MAC_JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'


def run_step(title, cmd):
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    if r.returncode != 0:
        print(f'FAIL [{title}]')
        if r.stdout:
            print(r.stdout.strip())
        if r.stderr:
            print(r.stderr.strip())
        sys.exit(1)
    out = r.stdout.strip()
    print(f'PASS [{title}]' + (f' — {out}' if out else ''))


def static_integrity_check():
    studio = (SRC / 'studio.html').read_text('utf-8')
    built = OUT.read_text('utf-8')
    app = (SRC / 'js' / 'app.js').read_text('utf-8')

    # 1. 重复 ID 检查
    ids = re.findall(r'\bid="([^"]+)"', studio)
    dups = {k: v for k, v in Counter(ids).items() if v > 1}
    if dups:
        raise SystemExit(f'FAIL [静态审计] src/studio.html 存在重复 id: {dups}')

    # 2. data-cmd 完整性检查
    cmds_html = set(re.findall(r'data-cmd="([^"]+)"', studio))
    block = app[app.index('const commands = {'):app.index("document.addEventListener('click'")]
    cmds_def = set(re.findall(r'^\s{2}([a-zA-Z0-9_]+)\s*(?::|\(|,)', block, re.M))
    missing = sorted(cmds_html - cmds_def)
    if missing:
        raise SystemExit(f'FAIL [静态审计] 存在未实现的 data-cmd: {missing}')

    # 3. 占位符泄漏检查
    leaks = re.findall(r'__(?:WORKBENCH_CSS|ASU_CSS|ASSETS|SEED|BUILT_PATH|MODULES)__', built)
    if leaks:
        raise SystemExit(f'FAIL [静态审计] 产物中残留未替换占位符: {leaks}')

    # 4. build.py MODULES 与 src/js/*.js 一一对应检查（防止遗漏或僵尸模块）
    build_src = (ROOT / 'build.py').read_text('utf-8')
    m_mod = re.search(r"MODULES\s*=\s*\[([^\]]+)\]", build_src)
    mods_in_build = set(re.findall(r"'([^']+)'", m_mod.group(1))) if m_mod else set()
    mods_on_disk = {p.stem for p in (SRC / 'js').glob('*.js')}
    if mods_in_build != mods_on_disk:
        raise SystemExit(f'FAIL [静态审计] build.py MODULES 与 src/js 不一致: build-disk={mods_in_build - mods_on_disk}, disk-build={mods_on_disk - mods_in_build}')

    # 5. 检查 src/js 中不含调试用的 console.log
    dbg_hits = []
    for p in sorted((SRC / 'js').glob('*.js')):
        for ln_no, ln in enumerate(p.read_text('utf-8').splitlines(), 1):
            if re.search(r'\bconsole\.log\s*\(', ln):
                dbg_hits.append(f'{p.name}:{ln_no}')
    if dbg_hits:
        raise SystemExit(f'FAIL [静态审计] 存在残留调试日志 console.log: {dbg_hits}')

    print(f'PASS [静态审计] — {len(ids)} 个唯一 ID，{len(cmds_html)} 个命令绑定，{len(mods_on_disk)} 个模块对齐，0 残留日志/占位符')


def js_syntax_and_tests():
    built = OUT.read_text('utf-8')
    m = re.search(r'<script>([\s\S]*)</script>\s*</body>', built)
    if not m:
        raise SystemExit('FAIL [语法校验] 未在构建产物中找到内联脚本')

    js_files = sorted((SRC / 'js').glob('*.js'))
    node_bin = shutil.which('node')
    jsc_bin = MAC_JSC if pathlib.Path(MAC_JSC).exists() else shutil.which('jsc')

    if node_bin:
        with tempfile.TemporaryDirectory() as td:
            bj = pathlib.Path(td) / 'built.js'
            bj.write_text(m.group(1), 'utf-8')
            for p in js_files + [bj]:
                r = subprocess.run([node_bin, '--check', str(p)], capture_output=True, text=True)
                if r.returncode != 0:
                    raise SystemExit(f'FAIL [语法校验] {p.name}:\n{r.stderr}')
        print(f'PASS [语法校验] — {len(js_files)} 个模块 + 构建产物（Node.js）')
        run_step('单元测试', [node_bin, str(ROOT / 'tests' / 'run-tests.js')])
        return

    if not jsc_bin:
        raise SystemExit('FAIL [测试引擎] 未找到 node 或 JavaScriptCore (jsc)')

    with tempfile.TemporaryDirectory() as td:
        td = pathlib.Path(td)
        bj = td / 'built.js'
        bj.write_text(m.group(1), 'utf-8')
        paths = [str(p) for p in js_files] + [str(bj)]
        chk = td / 'syntax.js'
        chk.write_text(f'const paths = {paths!r}; for (const p of paths) new Function(read(p)); print("OK:" + paths.length);', 'utf-8')
        r = subprocess.run([jsc_bin, str(chk)], capture_output=True, text=True)
        if r.returncode != 0:
            raise SystemExit(f'FAIL [语法校验] {r.stderr}')
        print(f'PASS [语法校验] — {len(js_files)} 个模块 + 构建产物（JavaScriptCore）')

        test_src = (ROOT / 'tests' / 'run-tests.js').read_text('utf-8')
        runner = td / 'run.js'
        runner.write_text(f'''
const root = {str(ROOT)!r};
function require(name) {{
  if (name === 'fs') return {{ readFileSync: (p) => read(p) }};
  if (name === 'path') return {{ join: (...a) => a.join('/').replace(/\\/+/g, '/').replace(/[^/]+\\/\\.\\.\\//g, '') }};
  if (name === 'assert') return {{
    ok: (v, msg) => {{ if (!v) throw new Error(msg || 'assert.ok failed'); }},
    strictEqual: (a, b, msg) => {{ if (a !== b) throw new Error(msg || (a + ' !== ' + b)); }},
    deepStrictEqual: (a, b, msg) => {{ if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(msg || (JSON.stringify(a) + ' !== ' + JSON.stringify(b))); }},
  }};
  if (name === 'vm') return {{
    createContext: (c) => c,
    runInContext: (code, ctx) => {{ const fn = new Function('with(this){{' + code + '}}'); fn.call(ctx); }},
  }};
  throw new Error('unsupported require: ' + name);
}}
const __dirname = root + '/tests';
const process = {{ exitCode: 0 }};
const console = {{ log: (...a) => print(a.join(' ')), error: (...a) => print('ERR: ' + a.join(' ')) }};
const TextDecoder = function() {{ this.decode = () => ''; }};
const DecompressionStream = function() {{}};
{test_src}
if (process.exitCode) throw new Error('TESTS_FAILED');
''', 'utf-8')
        run_step('单元测试', [jsc_bin, str(runner)])


if __name__ == '__main__':
    run_step('单文件构建', [sys.executable, str(ROOT / 'build.py')])
    run_step('隐私脱敏扫描', [sys.executable, str(ROOT / 'tests' / 'privacy-check.py')])
    static_integrity_check()
    js_syntax_and_tests()
    print('\nALL CHECKS PASSED.')
