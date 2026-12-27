import { test, expect, type Page } from '@playwright/test'
import { encodeShare } from '../src/judge.ts'

type Lang = 'c' | 'cpp' | 'java' | 'python' | 'js' | 'ts' | 'go' | 'ruby' | 'php'

// Each program reads "a b" and prints a+b, or spins forever when the first token is "loop".
// Compiled languages report a broken program as a compile error; interpreters only fail once running.
const PROGRAMS: Record<Lang, { good: string; broken: string; brokenMessage: RegExp; brokenVerdict: 'Compile error' | 'Runtime error' }> = {
  c: {
    good: `#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(void) {
    char s[64];
    scanf("%63s", s);
    if (strcmp(s, "loop") == 0) for (;;) {}
    long long b;
    scanf("%lld", &b);
    printf("%lld\\n", atoll(s) + b);
    return 0;
}`,
    broken: 'int main(void) { return x; }',
    brokenMessage: /undeclared identifier 'x'/,
    brokenVerdict: 'Compile error',
  },
  cpp: {
    good: `#include <bits/stdc++.h>
using namespace std;
int main() { string s; cin >> s; if (s == "loop") for (;;) {} long long b; cin >> b; cout << stoll(s) + b << "\\n"; }`,
    broken: 'int main() { return x; }',
    brokenMessage: /undeclared identifier 'x'/,
    brokenVerdict: 'Compile error',
  },
  java: {
    good: `import java.util.*;
public class Main { public static void main(String[] args) { Scanner in = new Scanner(System.in); String s = in.next(); if (s.equals("loop")) while (true) {} System.out.println(Long.parseLong(s) + in.nextLong()); } }`,
    broken: 'public class Main { public static void main(String[] args) { return x; } }',
    brokenMessage: /Main\.java:1: error/,
    brokenVerdict: 'Compile error',
  },
  python: {
    good: `a = input().split()
if a[0] == "loop":
    while True: pass
print(int(a[0]) + int(a[1]))`,
    broken: 'def f(:\n    pass',
    brokenMessage: /SyntaxError/,
    brokenVerdict: 'Compile error',
  },
  js: {
    good: `const s = input();
if (s === "loop") { while (true) {} }
const [a, b] = s.split(" ").map(Number);
print(a + b);`,
    broken: 'function f( {',
    brokenMessage: /SyntaxError|Unexpected/,
    brokenVerdict: 'Compile error',
  },
  ts: {
    good: `const s: string = input()!;
if (s === "loop") { while (true) {} }
const [a, b]: number[] = s.split(" ").map(Number);
print(a + b);`,
    broken: 'const x: = 5;',
    brokenMessage: /Unexpected token/,
    brokenVerdict: 'Compile error',
  },
  go: {
    good: `package main

import (
	"bufio"
	"fmt"
	"os"
)

func main() {
	reader := bufio.NewReader(os.Stdin)
	var s string
	fmt.Fscan(reader, &s)
	if s == "loop" {
		for {
		}
	}
	var a, b int64
	fmt.Sscan(s, &a)
	fmt.Fscan(reader, &b)
	fmt.Println(a + b)
}`,
    broken: `package main

func main() { undefinedThing() }`,
    brokenMessage: /undefined/,
    brokenVerdict: 'Runtime error',
  },
  ruby: {
    good: `s = gets.split
loop { } if s[0] == "loop"
puts s.map(&:to_i).sum`,
    broken: 'def f(',
    brokenMessage: /SyntaxError|error/,
    brokenVerdict: 'Runtime error',
  },
  php: {
    good: `<?php
$line = trim(fgets(STDIN));
if ($line === "loop") { while (true) {} }
$p = array_map('intval', explode(' ', $line));
echo array_sum($p), "\\n";`,
    broken: '<?php echo ;',
    brokenMessage: /Parse error/,
    brokenVerdict: 'Runtime error',
  },
}

async function open(page: Page, lang: Lang, code: string, tests: { input: string; expected: string }[]) {
  await page.addInitScript((seed) => {
    if (location.port !== '5199' || location.hostname !== '127.0.0.1') return
    localStorage.setItem('loopback:lang', JSON.stringify(seed.lang))
    localStorage.setItem(`loopback:code:${seed.lang}`, JSON.stringify(seed.code))
    localStorage.setItem('loopback:tests', JSON.stringify(seed.tests))
  }, { lang, code, tests })
  await page.goto('/')
}

const verdict = (page: Page, i: number) => page.locator('#test-list > li').nth(i).locator('.verdict')

for (const lang of Object.keys(PROGRAMS) as Lang[]) {
  test(`${lang}: accepted, wrong answer, time limit, then recovers`, async ({ page }) => {
    await open(page, lang, PROGRAMS[lang].good, [
      { input: '2 3\n', expected: '5\n' },
      { input: '40 2\n', expected: '41\n' },
      { input: 'loop\n', expected: '' },
      { input: '7 8\n', expected: '15\n' },
    ])
    await page.getByRole('button', { name: 'Run all tests' }).click()

    await expect(verdict(page, 0)).toHaveText('Accepted')
    await expect(verdict(page, 1)).toHaveText('Wrong answer')
    await expect(page.locator('#test-list > li').nth(1).locator('.diff')).toHaveText('Line 1: expected "41", got "42"')
    await expect(verdict(page, 2)).toHaveText('Time limit exceeded')
    await expect(verdict(page, 3)).toHaveText('Accepted')
    await expect(page.locator('#status')).toHaveText(/Ran 4 tests\. 2 of 3 accepted\./)
  })

  test(`${lang}: a broken program reports ${PROGRAMS[lang].brokenVerdict}`, async ({ page }) => {
    await open(page, lang, PROGRAMS[lang].broken, [{ input: '1 1\n', expected: '2\n' }])
    await page.getByRole('button', { name: 'Run all tests' }).click()
    await expect(verdict(page, 0)).toHaveText(PROGRAMS[lang].brokenVerdict)
    // PHP's CGI build prints its errors to stdout, so that's where its message lands.
    const message = PROGRAMS[lang].brokenVerdict === 'Compile error'
      ? page.locator('#compile-error')
      : page.locator('#test-list > li').first().locator(lang === 'php' ? '.stdout' : '.stderr')
    await expect(message).toHaveText(PROGRAMS[lang].brokenMessage)
  })
}

test('java: every kind of stuck loop stops at the time limit, and System.exit works', async ({ page }) => {
    await open(page, 'java', `import java.util.*;
public class Main {
    public static void main(String[] args) {
        Scanner in = new Scanner(System.in);
        String s = in.next();
        if (s.equals("while")) while (true) {}
        if (s.equals("for")) for (;;);
        if (s.equals("do")) do {} while (true);
        if (s.equals("catch")) while (true) { try { while (true) {} } catch (Throwable t) {} }
        if (s.equals("exit")) { System.out.println("bye"); System.exit(0); }
        System.out.println(Long.parseLong(s) + in.nextLong());
    }
}`, [
      { input: 'while\n', expected: '' },
      { input: 'for\n', expected: '' },
      { input: 'do\n', expected: '' },
      { input: 'catch\n', expected: '' },
      { input: 'exit\n', expected: 'bye\n' },
      { input: '7 8\n', expected: '15\n' },
    ])
    await page.getByRole('button', { name: 'Run all tests' }).click()
    for (const i of [0, 1, 2, 3]) await expect(verdict(page, i)).toHaveText('Time limit exceeded')
    await expect(verdict(page, 4)).toHaveText('Accepted')
    await expect(verdict(page, 5)).toHaveText('Accepted')
  })

// User code runs on the site's own origin. It must not reach the offline cache (it could rewrite the site's code)
// or any other storage shared with the page, or start a worker that would have those APIs again.
const PROBE = `typeof caches + " " + typeof indexedDB + " " + typeof Worker + " " + typeof navigator.storage`
for (const [lang, code] of [
  ['js', `print(${PROBE})`],
  ['python', `import js\nprint(js.eval(${JSON.stringify(PROBE)}))`],
] as const) {
  test(`${lang}: user code cannot reach the site's cache or storage`, async ({ page }) => {
    await open(page, lang, code, [{ input: '', expected: 'undefined undefined undefined undefined\n' }])
    await page.getByRole('button', { name: 'Run all tests' }).click()
    await expect(verdict(page, 0)).toHaveText('Accepted')
  })
}

for (const lang of ['js', 'ts'] as const) {
  test(`${lang}: timers left by a program stop after the run`, async ({ page }) => {
    await open(page, lang, `setInterval(() => { globalThis.n = (globalThis.n ?? 0) + 1 }, 1)\nprint(typeof globalThis.n)`, [])
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(page.locator('#stdout')).toHaveText('undefined\n')
    await page.waitForTimeout(200)
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(page.locator('#stdout')).toHaveText('undefined\n')
  })
}

// The main action: run once with your own input, like an online compiler.
test('run with your own input, then a time limit, from the keyboard', async ({ page }) => {
  await open(page, 'cpp', PROGRAMS.cpp.good, [])
  await expect(page.locator('#no-tests')).toBeVisible()
  await page.locator('#stdin').fill('20 22\n')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('#run-verdict')).toHaveText('Finished')
  await expect(page.locator('#stdout')).toHaveText('42\n')

  await page.locator('#stdin').fill('loop\n')
  await page.locator('#stdin').press('Control+Enter')
  await expect(page.locator('#run-verdict')).toHaveText('Time limit exceeded')

  await page.reload()
  await expect(page.locator('#stdin')).toHaveValue('loop\n')
})

test('cpp: autocomplete suggests words already in the file', async ({ page }) => {
  await open(page, 'cpp', 'int main() { long long answer_total = 0;\n', [])
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('answer_t')
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('answer_total')
})

test('c and cpp: LOCAL is defined, so #ifdef LOCAL debug code runs', async ({ page }) => {
  await open(page, 'cpp', '#include <iostream>\nint main() {\n#ifdef LOCAL\n    std::cout << "local\\n";\n#endif\n}\n', [])
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('#stdout')).toHaveText('local\n')
})

test('input from a file, output to a file', async ({ page }) => {
  await open(page, 'cpp', PROGRAMS.cpp.good, [])
  await page.locator('#input-file').setInputFiles({ name: 'big.txt', mimeType: 'text/plain', buffer: Buffer.from('20 22\n') })
  await expect(page.locator('#stdin')).toHaveValue('20 22\n')
  await expect(page.locator('#download-output')).toBeHidden()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('#stdout')).toHaveText('42\n')
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download-output').click()])
  expect(download.suggestedFilename()).toBe('output.txt')
  const chunks: Buffer[] = []
  for await (const c of await download.createReadStream()) chunks.push(c as Buffer)
  expect(Buffer.concat(chunks).toString()).toBe('42\n')
})

test('light theme and code font size, kept after a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await open(page, 'js', 'print(1)', [])
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(await bg()).toBe('rgb(9, 9, 10)')
  await page.locator('.theme-seg[data-theme-val="light"]').click()
  await page.keyboard.press('Control+k')
  await page.getByRole('option', { name: 'Code Font Size: 20 px' }).click()
  await page.keyboard.press('Escape')
  expect(await bg()).toBe('rgb(217, 214, 206)')
  await expect(page.locator('.cm-content')).toHaveCSS('font-size', '20px')
  await page.reload()
  expect(await bg()).toBe('rgb(217, 214, 206)')
  await expect(page.locator('.cm-content')).toHaveCSS('font-size', '20px')
  // "Same as system" follows the OS setting.
  await page.locator('.theme-seg[data-theme-val="auto"]').click()
  expect(await bg()).toBe('rgb(9, 9, 10)')
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await bg()).toBe('rgb(217, 214, 206)')
})

test('invalid share warning persists, mobile keeps share/io usable, and the palette follows the busy state', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    localStorage.setItem('loopback:lang', JSON.stringify('python'))
    localStorage.setItem('loopback:code:python', JSON.stringify('print(99)\n'))
    localStorage.setItem('loopback:rightTab', JSON.stringify('tests'))
  })

  // 1. Invalid share hash retains warning in status
  await page.goto('/#not-valid-share')
  await page.reload()
  await expect(page.locator('#status')).toHaveText('Invalid share link ignored; kept saved workspace.')

  // 2. Mobile keeps Share + Palette accessible and I/O visible despite desktop rightTab="tests"
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('#share')).toBeVisible()
  await expect(page.locator('#cmd-trigger')).toBeVisible()
  await page.locator('.mobile-seg-btn[data-mobile-view="io"]').click()
  await expect(page.locator('#stdin')).toBeVisible()

  // 3. Ctrl+K language switch stays disabled while code is running
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(() => localStorage.setItem('loopback:rightTab', JSON.stringify('all')))
  await open(page, 'js', PROGRAMS.js.good, [])
  await page.locator('#stdin').fill('loop\n')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('option', { name: 'Switch language to Python' })).toBeDisabled()
  // ...and is enabled again in the open palette once the run stops at the time limit.
  await expect(page.getByRole('option', { name: 'Switch language to Python' })).toBeEnabled()
  await page.keyboard.press('Escape')
})

test('Restore previous after a share link for another language brings back both languages and the tests', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    localStorage.setItem('loopback:lang', JSON.stringify('js'))
    localStorage.setItem('loopback:code:js', JSON.stringify('print("my js")'))
    localStorage.setItem('loopback:code:python', JSON.stringify('print("my python")'))
    localStorage.setItem('loopback:tests', JSON.stringify([{ input: 'my input', expected: 'my output' }]))
  })
  const hash = await encodeShare({ lang: 'python', code: 'print("shared")', tests: [{ input: 'shared input', expected: 'shared output' }] })
  await page.goto('/#' + hash)
  await page.reload()
  await expect(page.locator('#lang')).toHaveValue('python')
  await expect(page.locator('.cm-content')).toHaveText('print("shared")')

  await page.getByRole('button', { name: 'Restore previous' }).click()
  await expect(page.locator('#share-banner')).toBeHidden()
  expect(await page.evaluate(() => location.hash)).toBe('')

  await page.reload()
  await expect(page.locator('#lang')).toHaveValue('js')
  await expect(page.locator('.cm-content')).toHaveText('print("my js")')
  await expect(page.locator('#test-list > li')).toHaveCount(1)
  await expect(page.locator('.input')).toHaveValue('my input')
  await expect(page.locator('.expected')).toHaveValue('my output')
  await page.locator('#lang').selectOption('python')
  await expect(page.locator('.cm-content')).toHaveText('print("my python")')
})

test('Ctrl+Shift+K deletes the line in the editor and does not open the command palette', async ({ page }) => {
  await open(page, 'js', 'print(1)\nprint(2)', [])
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+Shift+K')
  await expect(page.locator('.cm-content')).toHaveText('print(2)')
  await expect(page.locator('#command-palette')).toBeHidden()
  await page.keyboard.press('Control+k')
  await expect(page.locator('#command-palette')).toBeVisible()
})

test('Run and Run tests show their results on mobile, in Zen mode, and from the desktop tests tab', async ({ page }) => {
  await open(page, 'js', PROGRAMS.js.good, [{ input: '1 2\n', expected: '3\n' }])
  await page.locator('#zen-toggle').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.mobile-seg-btn[data-mobile-view="io"]').click()
  await expect(page.locator('#stdin')).toBeVisible()
  await page.locator('.mobile-seg-btn[data-mobile-view="editor"]').click()
  await page.locator('#mobile-run').click()
  await expect(page.locator('#stdout')).toBeVisible()
  await expect(page.locator('#stdout')).toHaveText('5\n')
  await page.locator('#mobile-run-tests').click()
  await expect(verdict(page, 0)).toBeVisible()
  await expect(verdict(page, 0)).toHaveText('Accepted')

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator('#zen-toggle').click()
  await page.getByRole('tab', { name: /Sample tests/ }).click()
  await expect(page.locator('#stdin')).toBeHidden()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('#stdout')).toBeVisible()
  await expect(page.locator('#stdout')).toHaveText('5\n')
})

test('snippets: create custom snippet with placeholders, reload, insert via prefix, and isolate by language', async ({ page }) => {
  await open(page, 'cpp', '', [])
  await page.getByRole('button', { name: 'Snippets' }).click()
  await expect(page.locator('#custom-snippet-form')).toBeHidden()
  await page.getByRole('button', { name: '+ New snippet' }).click()
  await expect(page.locator('#custom-snippet-form')).toBeVisible()
  await page.locator('#cancel-custom-snippet').click()
  await expect(page.locator('#custom-snippet-form')).toBeHidden()

  // Invalid prefix like "123" must be rejected rather than saved.
  await page.getByRole('button', { name: '+ New snippet' }).click()
  await page.locator('#custom-snippet-prefix').fill('123')
  await page.locator('#custom-snippet-title').fill('Invalid')
  await page.locator('#custom-snippet-code').fill('int x = 1;')
  await page.getByRole('button', { name: 'Save snippet' }).click()
  await expect(page.locator('#custom-snippet-form')).toBeVisible()
  await expect(page.locator('#snippet-list')).not.toContainText('Invalid')

  await page.locator('#custom-snippet-prefix').fill('mysum')
  await page.locator('#custom-snippet-title').fill('Custom sum helper')
  await page.locator('#custom-snippet-code').fill('long long ${1:val} = ${2:42};')
  await page.getByRole('button', { name: 'Save snippet' }).click()
  await expect(page.locator('#custom-snippet-form')).toBeHidden()
  await expect(page.locator('#snippet-list')).toContainText('Custom sum helper')

  // Built-in snippet inserts and moves cursor inside/after it (not left at position 0 before it).
  await page.locator('#snippet-list > li', { hasText: 'Binary Search' }).getByRole('button', { name: 'Insert' }).click()
  await page.keyboard.type('1')
  await page.keyboard.press('Tab')
  await page.keyboard.type('maxN')
  await expect(page.locator('.cm-content')).toContainText('long long lo = 1, hi = maxN, ans = -1;')

  await page.reload()
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('mysum')
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('mysum')
  await page.locator('.cm-tooltip-autocomplete li', { hasText: 'mysum' }).click()
  await page.keyboard.type('ans')
  await page.keyboard.press('Tab')
  await page.keyboard.type('99')
  await expect(page.locator('.cm-content')).toContainText('long long ans = 99;')

  // Language isolation & escaping: saving selected Ruby interpolation keeps #{x} intact on insert.
  await page.locator('#lang').selectOption('ruby')
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('puts "#{x}"')
  await page.keyboard.press('Control+a')
  await page.getByRole('button', { name: 'Snippets' }).click()
  await expect(page.locator('#snippet-list')).not.toContainText('Custom sum helper')
  await page.getByRole('button', { name: '+ New snippet' }).click()
  await page.locator('#custom-snippet-prefix').fill('interp')
  await page.locator('#custom-snippet-title').fill('Ruby interpolation')
  await page.getByRole('button', { name: 'Save snippet' }).click()
  await expect(page.locator('#snippet-list')).toContainText('Ruby interpolation')
  // Clicking padding inside the dialog must not close it.
  await page.locator('#snippets-dialog').click({ position: { x: 4, y: 4 } })
  await expect(page.locator('#snippets-dialog')).toHaveAttribute('open', '')
  await page.locator('#close-snippets').click()
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('interp')
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('interp')
  await page.locator('.cm-tooltip-autocomplete li', { hasText: 'interp' }).click()
  await expect(page.locator('.cm-content')).toContainText('puts "#{x}"')
  // Inserted from the dialog, a body with no tab stops leaves the caret after it.
  await page.getByRole('button', { name: 'Snippets' }).click()
  await page.locator('#snippet-list > li', { hasText: 'Ruby interpolation' }).getByRole('button', { name: 'Insert' }).click()
  await page.keyboard.type(' # end')
  await expect(page.locator('.cm-content')).toContainText('puts "#{x}"puts "#{x}" # end')
})

test('scratchpad notes persist across reload and stopwatch counts and resets cleanly', async ({ page }) => {
  await open(page, 'js', 'print(1)', [])
  await page.getByRole('button', { name: 'Scratchpad' }).click()
  await page.locator('#scratchpad').fill('O(N log N) DP transition')
  await page.locator('#scratchpad').press('Control+Enter')
  await page.locator('#scratchpad-dialog').click({ position: { x: 4, y: 4 } }) // the dialog's padding, not the backdrop
  await expect(page.locator('#scratchpad-dialog')).toBeVisible()
  await page.locator('#stopwatch-toggle').click()
  await expect(page.locator('#stopwatch-display')).not.toHaveText('00:00')
  await page.locator('#stopwatch-toggle').click()
  await expect(page.locator('#stopwatch-toggle')).toHaveText('Resume')
  await page.locator('#stopwatch-reset').click()
  await expect(page.locator('#stopwatch-display')).toHaveText('00:00')
  await expect(page.locator('#run-verdict')).toBeEmpty() // Control+Enter in the scratchpad did not run the code

  await page.reload()
  await page.getByRole('button', { name: 'Scratchpad' }).click()
  await expect(page.locator('#scratchpad')).toHaveValue('O(N log N) DP transition')
})

test('scratchpad says when the notes are too large to save', async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'loopback:scratchpad') throw new DOMException('Quota exceeded', 'QuotaExceededError')
      setItem.call(this, key, value)
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Scratchpad' }).click()
  await expect(page.locator('#scratchpad-unsaved')).toBeHidden()
  await page.locator('#scratchpad').fill('O(N) two pointers')
  await expect(page.locator('#scratchpad-unsaved')).toBeVisible()
})

test('compile errors show inline editor markers and jump to error line, then clear when fixed', async ({ page }) => {
  // Warning on line 2 precedes error on line 3: Jump must target the first error (line 3), not the warning.
  await open(page, 'cpp', 'int main() {\n    int unused = 0;\n    return x;\n}\n', [])
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('#run-verdict')).toHaveText('Compile error')
  await expect(page.locator('.cm-lintRange-error')).toBeVisible()
  await expect(page.locator('#jump-error')).toHaveText('Jump to line 3')
  await page.locator('#jump-error').click()
  await expect(page.locator('.cm-content')).toBeFocused()
  await expect(page.locator('.cm-line').nth(2)).toHaveClass(/cm-activeLine/)

  // Inserting blank lines above the error shifts both the marker and the jump target.
  await page.locator('.cm-line').first().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(page.locator('#jump-error')).toHaveText('Jump to line 5')
  await page.locator('#jump-error').click()
  await expect(page.locator('.cm-line').nth(4)).toHaveClass(/cm-activeLine/)
  await expect(page.locator('.cm-line').nth(4)).toContainText('return x;')

  // PHP parse errors land on stdout; verify inline marker + jump target still appear.
  await open(page, 'php', '<?php\necho ;\n', [])
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('#run-verdict')).toHaveText('Runtime error')
  await expect(page.locator('.cm-lintRange-error')).toBeVisible()
  await expect(page.locator('#jump-error')).toHaveText('Jump to line 2')

  await open(page, 'cpp', PROGRAMS.cpp.good, [])
  await page.locator('#stdin').fill('2 3\n')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('#stdout')).toHaveText('5\n')
  await expect(page.locator('.cm-lintRange-error')).toHaveCount(0)
  await expect(page.locator('#jump-error')).toBeHidden()
})

test('+ Test saves the executed input even if stdin is edited afterwards, and Paste samples imports tests', async ({ page }) => {
  await open(page, 'js', PROGRAMS.js.good, [])
  await expect(page.locator('#bulk-panel')).toBeHidden()
  await page.locator('#stdin').fill('10 15\n')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('#stdout')).toHaveText('25\n')

  await page.locator('#stdin').fill('99 99\n')
  await page.locator('#save-to-tests').click()
  await expect(page.locator('#status')).toHaveText('Saved run as Test 1.')
  await expect(page.locator('#test-list > li')).toHaveCount(1)
  await expect(page.locator('#test-list > li').first().locator('.input')).toHaveValue('10 15\n')
  await expect(page.locator('#test-list > li').first().locator('.expected')).toHaveValue('25\n')

  await page.locator('#toggle-bulk').click()
  await expect(page.locator('#bulk-panel')).toBeVisible()
  await page.locator('#cancel-bulk').click()
  await expect(page.locator('#bulk-panel')).toBeHidden()

  await page.locator('#toggle-bulk').click()
  await page.locator('#bulk-input').fill('Input\nCopy\n1 2\nOutput\nCopy\n3\n')
  await page.locator('#apply-bulk').click()
  await expect(page.locator('#bulk-panel')).toBeHidden()
  await expect(page.locator('#status')).toHaveText('Imported 1 test.')
  await expect(page.locator('#test-list > li')).toHaveCount(2)
  await expect(page.locator('#test-list > li').nth(1).locator('.input')).toHaveValue('1 2\n')
  await expect(page.locator('#test-list > li').nth(1).locator('.expected')).toHaveValue('3\n')

  await page.getByRole('button', { name: 'Run all tests' }).click()
  await expect(verdict(page, 0)).toHaveText('Accepted')
  await expect(verdict(page, 1)).toHaveText('Accepted')

  // Warn when localStorage quota is exceeded.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError') }
  })
  await page.locator('#save-to-tests').click()
  await expect(page.locator('#status')).toContainText('Too large to keep after a reload.')
  await page.locator('#toggle-bulk').click()
  await page.locator('#bulk-input').fill('Input\n3 4\nOutput\n7\n')
  await page.locator('#apply-bulk').click()
  await expect(page.locator('#status')).toContainText('Too large to keep after a reload.')
})

test('stop button terminates an infinite loop and allows running again cleanly', async ({ page }) => {
  await open(page, 'js', PROGRAMS.js.good, [{ input: 'loop\n', expected: '' }, { input: '2 3\n', expected: '5\n' }])
  await page.locator('#stdin').fill('loop\n')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  const stopBtn = page.getByRole('button', { name: 'Stop', exact: true })
  await expect(stopBtn).toBeVisible()
  await stopBtn.click()
  await expect(page.locator('#run-verdict')).toHaveText('Stopped')
  await expect(page.locator('#status')).toHaveText('Stopped.')
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeVisible()

  await page.locator('#stdin').fill('20 22\n')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.locator('#stdout')).toHaveText('42\n')
  await expect(page.locator('#run-verdict')).toHaveText('Finished')
  await expect(page.locator('#status')).not.toHaveText('Stopped.')

  await page.getByRole('button', { name: 'Run all tests' }).click()
  await expect(stopBtn).toBeVisible()
  await stopBtn.click()
  await expect(verdict(page, 0)).toHaveText('Stopped')

  await page.locator('#test-list > li').first().locator('textarea').first().fill('4 5\n')
  await page.locator('#test-list > li').first().locator('textarea').nth(1).fill('9\n')
  await page.getByRole('button', { name: 'Run all tests' }).click()
  await expect(verdict(page, 0)).toHaveText('Accepted')
  await expect(verdict(page, 1)).toHaveText('Accepted')
})

test('on a phone, Run turns into Stop in the run bar, and Jump to line opens the Code view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, 'js', PROGRAMS.js.good, [])
  await page.locator('.mobile-seg-btn[data-mobile-view="io"]').click()
  await page.locator('#stdin').fill('loop\n')
  await page.locator('#mobile-run').click()
  const stop = page.getByRole('button', { name: 'Stop', exact: true })
  await expect(stop).toBeVisible()
  await stop.click()
  await expect(page.locator('#run-verdict')).toHaveText('Stopped')

  await open(page, 'ts', 'print(1)\nconst x: = 5;', [])
  await page.locator('#mobile-run').click()
  await expect(page.locator('#jump-error')).toHaveText('Jump to line 2')
  await page.locator('#jump-error').click()
  await expect(page.locator('.cm-content')).toBeVisible()
  await expect(page.locator('.cm-content')).toBeFocused()
})

test('pixel favicon, apple-touch-icon, and manifest serve the LOOP_ORBIT branding', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#pixel-logo rect')).toHaveCount(109)

  const iconHref = await page.locator('link[rel="icon"]').getAttribute('href')
  const appleHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href')
  expect(iconHref).toBe('icon.svg')
  expect(appleHref).toBe('apple-touch-icon.png')
  expect(manifestHref).toBe('manifest.webmanifest')

  const [iconRes, appleRes, manifestRes] = await Promise.all([
    page.request.get('/icon.svg'),
    page.request.get('/apple-touch-icon.png'),
    page.request.get('/manifest.webmanifest'),
  ])
  expect(iconRes.status()).toBe(200)
  expect(appleRes.status()).toBe(200)
  expect(manifestRes.status()).toBe(200)

  const svgText = await iconRes.text()
  expect(svgText).not.toMatch(/<script/i)
  expect(svgText).toContain('fill="#09090a"')

  const manifest = await manifestRes.json()
  expect(manifest.background_color).toBe('#09090a')
  expect(manifest.theme_color).toBe('#09090a')
})
